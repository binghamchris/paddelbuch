# Deployment Documentation

This directory contains the AWS CloudFormation files used to deploy and manage the Paddel Buch frontend on AWS Amplify in the `eu-central-1` region.

## Architecture

Paddel Buch is deployed as a static Jekyll site on AWS Amplify with the following components:
- **AWS Amplify App**: Hosts the static site with CI/CD
- **CloudFront CDN**: Serves content from edge locations
- **Custom Domain**: Configured with SSL certificate

## Environment Variables

The following environment variables must be configured in AWS Amplify:

### Required Variables

| Variable | Description | Example |
|----------|-------------|---------|
| `CONTENTFUL_SPACE_ID` | Contentful space identifier | `abc123xyz` |
| `CONTENTFUL_ACCESS_TOKEN` | Contentful Delivery API token | `CFPAT-xxxxx` |
| `CONTENTFUL_ENVIRONMENT` | Contentful environment (master/preview) | `master` |
| `MAPBOX_URL` | Mapbox tile URL with access token | `https://api.mapbox.com/styles/v1/...` |
| `SITE_URL` | Production site URL | `https://www.paddelbuch.ch` |

### Setting Environment Variables

Environment variables can be set in two ways:

1. **Via CloudFormation**: Pass values as parameters when deploying the stack
2. **Via Amplify Console**: Navigate to App Settings > Environment Variables

## Search API endpoint

The search API is served on a custom domain. Two parameters point the frontend at it, and
**both must change in the same deploy**:

| parameter | dev value |
|---|---|
| `EnvVarSearchApiEndpoint` | `https://search.dev.paddelbuch.ch/search` |
| `SearchApiCspHost` | `https://search.dev.paddelbuch.ch` |

No frontend code change is needed — both are CloudFormation parameters and the CSP
`connect-src` is assembled from `SearchApiCspHost`.

If the endpoint moves without the CSP host, the browser blocks the fetch under Content
Security Policy and **the server sees nothing at all**: no request, no log line, no metric,
no alarm. The symptom is "search is broken" against a perfectly healthy backend, visible only
in the browser console. That is why the two values travel together.

**Rollback** is reverting both to the generic endpoint,
`https://oog1eio5zc.execute-api.eu-central-1.amazonaws.com/prod/search` and
`https://oog1eio5zc.execute-api.eu-central-1.amazonaws.com`. That works because the backend
deliberately does not set `DisableExecuteApiEndpoint`, so the generic endpoint stays live.

Production, when it happens: `https://search.paddelbuch.ch/search` and
`https://search.paddelbuch.ch`.

## DNS: environment subdomain zones

`dns.yaml` creates the Route 53 hosted zone for an environment's subdomain — currently
`dev.paddelbuch.ch` in the dev account. The apex `paddelbuch.ch` zone lives in the
**production** account and is not managed by this template.

It is a separate stack from `frontend-deploy.yaml` on purpose. A hosted zone's four
nameservers are assigned by AWS at creation and cannot be chosen; the parent zone
delegates to those exact values. If the zone were destroyed and recreated it would come
back with **different** nameservers and the delegation would silently stop resolving —
no error anywhere, because the parent still points confidently at servers that no longer
host the zone. Keeping the zone out of the frequently-changing Amplify stack, with
`DeletionPolicy: Retain`, is what prevents that.

### Deploy

```bash
aws cloudformation deploy \
  --template-file dns.yaml \
  --stack-name paddelbuch-dns \
  --no-fail-on-empty-changeset \
  --profile paddelbuch-dev --region eu-central-1 \
  --parameter-overrides HostedZoneName=dev.paddelbuch.ch EnvironmentName=dev
```

### Creating the zone is not enough — the parent must delegate to it

**Until an `NS` record for the subdomain exists in the parent zone, nothing under
`dev.paddelbuch.ch` resolves anywhere on the internet.** The zone accepts records and
looks healthy in the console, but no resolver on earth can find it.

The practical consequence: an ACM certificate for `search.dev.paddelbuch.ch` validated by
DNS will sit in `PENDING_VALIDATION` indefinitely, because ACM resolves the validation
record through the public DNS hierarchy rather than by reading the zone directly. That is
the failure this section exists to prevent, since it presents as "ACM is broken" rather
than "DNS is not delegated".

The delegation is a **cross-account, production** change: the apex `paddelbuch.ch` zone
lives in the production account. `dns-delegation.yaml` performs it as IaC rather than a
console or CLI edit.

```bash
# 1. Read the dev zone's nameservers from its stack. Never copy them from
#    documentation -- a zone recreation changes them.
NS=$(aws cloudformation describe-stacks --stack-name paddelbuch-dns \
  --profile paddelbuch-dev --region eu-central-1 \
  --query 'Stacks[0].Outputs[?OutputKey==`NameServers`].OutputValue' --output text)

# 2. Deploy the delegation into the PRODUCTION account.
aws cloudformation deploy \
  --template-file dns-delegation.yaml \
  --stack-name paddelbuch-dns-delegation \
  --no-fail-on-empty-changeset \
  --profile paddelbuch-prod --region eu-central-1 \
  --parameter-overrides \
    ParentHostedZoneId=Z0408920ISG62DD5PPEU \
    SubdomainName=dev.paddelbuch.ch \
    "SubdomainNameServers=${NS// /}"
```

The apex zone carries the live site's `A` record, the `www` CNAME and the whole email
chain (`MX`, SPF, `_dmarc`, and DKIM CNAMEs for Google and ProtonMail). Preview with a
change set before executing and confirm it reports exactly **one** `Add` of an
`AWS::Route53::RecordSet` — CloudFormation only manages what it declares, so a stack
holding one record cannot disturb the rest, but the preview is cheap and the zone carries
mail.

#### Verifying it — and the trap that makes it look broken

`dig +short NS dev.paddelbuch.ch` is **not** a reliable check, and will very likely tell
you the delegation failed when it has not:

- A delegating nameserver returns NS records in the **authority** section as a referral,
  which `+short` does not print.
- Worse, if you queried the name *before* the delegation existed, your resolver cached the
  `NXDOMAIN`. The parent zone's SOA sets a negative-cache TTL of **86400**, so that false
  negative can persist for a day.

Both happened when this was first deployed: local `dig` reported `NXDOMAIN` from an
authoritative server while the record was demonstrably present in the zone.

Check against a public resolver over DoH instead, which bypasses the local cache:

```bash
curl -s -H 'accept: application/dns-json' \
  'https://cloudflare-dns.com/dns-query?name=dev.paddelbuch.ch&type=NS'
```

`"Status": 0` with four `Answer` entries means the delegation is live. Confirm the child
zone is actually reachable through it by asking for the `SOA` the same way.

Recorded for the record: dev zone `Z0319173110CBU9A6YYE1` delegated from apex zone
`Z0408920ISG62DD5PPEU` on 2026-08-28, to `ns-1727.awsdns-23.co.uk`,
`ns-373.awsdns-46.com`, `ns-1043.awsdns-02.org`, `ns-866.awsdns-44.net`.

### Consuming the zone from other stacks

The zone ID and name are published to SSM Parameter Store:

| parameter | value |
|---|---|
| `/paddelbuch/dev/dns/hosted-zone-id` | the zone ID |
| `/paddelbuch/dev/dns/hosted-zone-name` | `dev.paddelbuch.ch` |

SSM rather than a CloudFormation `Export`, deliberately. An export creates a hard
dependency: while another stack imports the value, this stack cannot be updated in any way
that changes it and cannot be deleted at all. That is the wrong coupling for a
foundational resource read by stacks in a different repository — the search API's custom
domain being the first of them. Standard SSM parameters are free.

### Cost

**$0.50/month per hosted zone**, plus $0.40 per million DNS queries. Worth stating
plainly: that is roughly four times the search backend's entire running cost (~$0.12/month)
and 2.5% of the $20 monthly budget. `DeletionPolicy: Retain` means deleting the stack does
**not** stop the charge — the zone must be removed deliberately.

## CloudFormation Deployment

### Prerequisites

- AWS CLI configured with appropriate credentials
- GitHub personal access token with repo access

### Deploy Command

```bash
aws cloudformation deploy \
  --template-file frontend-deploy.yaml \
  --stack-name paddelbuch-frontend \
  --region eu-central-1 \
  --profile <your-profile>-dev \
  --parameter-overrides \
    AppName=paddelbuch \
    AppDomainName=paddelbuch.ch \
    AppDescription="Swiss Paddle Sports Map" \
    AppStage=PRODUCTION \
    EnvVarMapboxUrl="<mapbox-url>" \
    EnvVarContentfulToken="<contentful-token>" \
    EnvVarContentfulSpace="<contentful-space-id>" \
    EnvVarContentfulEnv="master" \
    EnvVarSiteUrl="https://www.paddelbuch.ch" \
    GithubRepoUrl="https://github.com/<org>/<repo>" \
    GithubBranchName="main" \
    GithubToken="<github-token>"
```

## Custom rules: the 404 page

`CustomRules` in `frontend-deploy.yaml` make Amplify serve the site's own 404 page for a path with no file. Rules apply top down:

| Order | Source | Status | Target | Stage |
|---|---|---|---|---|
| 1 | `https://paddelbuch.ch` | `302` | `https://www.paddelbuch.ch` | production only |
| 2 | `/en/<*>` | `"404-200"` | `/en/404.html` | every stage |
| 3 | `/<*>` | `"404-200"` | `/404.html` | every stage |

- `404-200` is Amplify's **404 rewrite**. It applies only when no file matches. The URL stays, and the response is the target page with HTTP 404. Pages, `/api/*.json`, tiles, assets and the sitemap are not affected.
- `404` would be the **404 redirect**: a 302 to the target, which then answers 200, a soft 404. The first version of these rules used it. Do not use it here.
- The `/en/` rule must come before the catch-all, or English visitors get the German page.
- `_tests/unit/amplify-not-found-rules.test.js` checks the order and the status values. `_tests/browser/site-from-disk.js` reads the `404-200` rules and serves missing paths the way they do (`not-found-page.browser.spec.js`).

### Deploying a rule change

The rules change only when the stack is updated; an Amplify build does not apply them. Deploy dev first and check it. Deploy prod only after `dev` has been merged into `main`. The commands pass no `--parameter-overrides`, so `deploy` keeps the stack's current parameter values, NoEcho ones included.

1. Preview. This creates a change set and changes nothing:

   ```bash
   aws cloudformation deploy --template-file deploy/frontend-deploy.yaml \
     --stack-name paddelbuch-dev --region eu-central-1 --profile paddelbuch-dev \
     --no-execute-changeset
   aws cloudformation describe-change-set --change-set-name <ARN printed above> \
     --region eu-central-1 --profile paddelbuch-dev \
     --query 'Changes[].ResourceChange.{Id:LogicalResourceId,Action:Action,Replace:Replacement}'
   ```

   Expect exactly one change: `PaddelBuchApp`, `Modify`, `Replacement: False`.

2. Apply:

   ```bash
   aws cloudformation execute-change-set --change-set-name <same ARN> --region eu-central-1 --profile paddelbuch-dev
   aws cloudformation wait stack-update-complete --stack-name paddelbuch-dev --region eu-central-1 --profile paddelbuch-dev
   ```

3. Check dev (allow a few minutes after the update):

   ```bash
   B=https://dev.d1yyy5ru04e86p.amplifyapp.com
   for p in /gibt-es-nicht/ /en/gibt-es-nicht/ /einstiegsorte/gibt-es-nicht/ /assets/js/nope.js /api/nope.json \
            /gibt-es-nicht /gewaesser/seen/ /en/gewaesser/seen/ /gewaesser/bielersee /en/gewaesser/seen \
            /api/spots-de.json /api/tiles/spots/de/index.json /sitemap-index.xml /404.html /en/404.html /; do
     printf '%-40s ' "$p"; curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' "$B$p"
   done
   curl -s $B/gibt-es-nicht/    | grep -o '<title>[^<]*'   # Seite nicht gefunden | Paddel Buch
   curl -s $B/en/gibt-es-nicht/ | grep -o '<title>[^<]*'   # Page Not Found | Paddel Buch
   ```

   - Missing pages (`/gibt-es-nicht/`, `/en/gibt-es-nicht/`, `/einstiegsorte/gibt-es-nicht/`) and missing files answer **404** with the localised title and no redirect.
   - Existing pages, JSON, tiles, the sitemap and `/404.html` answer **200**.
   - A slashless directory URL (`/gewaesser/bielersee`, `/en/gewaesser/seen`) answers **301** to the URL with the slash. This is the one behaviour the local tests cannot reproduce. `/gibt-es-nicht` may answer either a 301 and then a 404, or a 404 directly.

4. Prod: once `dev` is merged into `main` and built, run the same steps with `--stack-name paddelbuch-prod --profile paddelbuch-prod`, then the checks against `https://www.paddelbuch.ch`. Also check that `https://paddelbuch.ch/x` still answers 302 to `https://www.paddelbuch.ch/x`.

### Plan B: slashless directory URLs answer 404

A 404 rewrite can make `/route` answer 404 instead of Amplify's own 301 to `/route/` (amplify-hosting issue #725). This fallback is untested against Amplify, so try it on dev first, and use it only if step 3 shows that problem. It limits the two rules, in both `CustomRules` branches, to paths that end in `/` or have a file extension. Slashless paths then keep the clean-URL 301:

```yaml
            - Source: </^\/en\/.*(\/|\.[^\/]+)$/>
              Status: "404-200"
              Target: /en/404.html
            - Source: </^.*(\/|\.[^\/]+)$/>
              Status: "404-200"
              Target: /404.html
```

It also needs `notFoundRules()` in `_tests/browser/site-from-disk.js` to accept regex sources, the expected rules in `_tests/unit/amplify-not-found-rules.test.js`, and `docs/frontend.md` ("404 page") updated.

## Security headers

`CustomHeaders` sets the CSP, HSTS, X-Frame-Options, X-XSS-Protection, X-Content-Type-Options, Referrer-Policy and Permissions-Policy on every file. See "Content Security Policy" in [docs/frontend.md](../docs/frontend.md). The Permissions-Policy names 38 features one by one on purpose, including names some browsers do not know yet: each is then already off when a browser adds it. Browsers ignore a name they do not know (Chrome logs a console warning). Do not trim the list.

## Build Process

The site is built using Jekyll with the following process (defined in `amplify.yml`):

1. **preBuild Phase**:
   - Install npm dependencies (`npm ci`)
   - Download and self-host Google Fonts (`npm run download-fonts`)
   - Copy vendor assets from node_modules (`npm run copy-assets`)
   - Install Ruby gem dependencies (`bundle install`)

2. **build Phase**:
   - Execute `bundle exec rake build:site` (parallel locale build pipeline)
   - Run JavaScript tests (`npm test`)

3. **artifacts**:
   - Output directory: `_site`
   - All files are deployed to CloudFront

A custom Docker build image (see [docs/custom-amplify-build-image/README.md](../docs/custom-amplify-build-image/README.md)) pre-packages Ruby 4.0.9 and Node.js 26 to speed up builds.

## Cache Configuration

Different content types have different cache TTLs (configured in the CloudFormation template's `CustomHeaders`):

| Content Type | Pattern | TTL | Rationale |
|--------------|---------|-----|-----------|
| HTML pages | `*.html` | 1 day | Content changes infrequently |
| Spatial tiles | `/api/tiles/**/*.json` | 7 days | Only changes on rebuild |
| API JSON | `/api/*.json` | 1 day | Balance freshness/performance |
| Static assets | `/assets/**/*` | 30 days | Immutable |
| Default | `**/*` | 6 hours | General content |

## Contentful Webhook Setup

To enable automatic rebuilds when content is published in Contentful:

1. Navigate to Contentful > Settings > Webhooks
2. Create a new webhook with the following settings:
   - **Name**: `Amplify Rebuild - Production`
   - **URL**: `https://webhooks.amplify.eu-central-1.amazonaws.com/prod/webhooks?...`
   - **Triggers**: Select "Publish" and "Unpublish" for Entry and Asset
   - **Filters**: Optionally filter by content type

### Getting the Webhook URL

1. Open AWS Amplify Console
2. Navigate to your app > Build settings > Build notifications
3. Copy the webhook URL for your branch

### Webhook Payload

Contentful will send a POST request with content change details. Amplify will trigger a new build automatically.

## Branch Strategy

| Branch | Environment | URL |
|--------|-------------|-----|
| `main` | Production | https://www.paddelbuch.ch |
| `dev` | Preview | https://develop.paddelbuch.ch |
| Feature branches | Preview | https://{branch}.paddelbuch.ch |

## Troubleshooting

### Build Failures

1. Check Amplify Console > Build logs for detailed error messages
2. Verify environment variables are set correctly
3. Ensure Ruby version matches `.ruby-version` file

### Content Not Updating

1. Verify Contentful webhook is configured and active
2. Check webhook delivery logs in Contentful
3. Manually trigger a build in Amplify Console if needed

### Cache Issues

1. Invalidate CloudFront cache via Amplify Console
2. Check browser developer tools for cache headers
3. Use cache-busting query parameters for testing

## Search limit codes — a contract shared with the backend

When the search backend refuses a request it returns a stable machine code, and
`assets/js/semantic-search.js` switches on that code rather than on the HTTP status or on
AWS's own prose. **Both sides must move together**; the backend half lives in
`infrastructure/template.yaml` in the searchengine repo and is documented in its README.

| code | status | generated by | retried | message |
|---|---|---|---|---|
| `quota_exceeded` (`scope: daily`) | 429 | API Gateway usage plan | **no** | wall-clock time of the next reset |
| `throttled` (`scope: burst`) | 429 | API Gateway usage plan | **no** | busy, try shortly — no countdown |
| `rate_limited` (`scope: ip`) | 429 | WAF custom response | **no** | wait ~5 minutes, from `Retry-After` |
| `unavailable` (`scope: transient`) | 5xx | API Gateway `DEFAULT_5XX` | once, delayed | busy, try shortly — no countdown |
| *(no code)* | 0 | nothing responded | once, delayed | generic error |

Three things about this that are easy to get wrong:

**Every edge body carries exactly two keys.** A body of `{"error": …}` alone is how the
backend's own e2e suite identifies a *Lambda*-produced response, so an edge body of that
shape is misclassified. `scope` is therefore structural, not decorative.

**The reset time is computed here, not sent by the server.** The quota period is a day and
resets at midnight UTC; `quotaResetTime()` derives that and renders it in the visitor's own
timezone. The server only says *which* limit was hit. A skewed client clock can only skew
what is displayed — the quota is enforced server-side regardless.

**Only two of the five limits get a number.** Burst throttling clears in under a second
and saturation in milliseconds, so a countdown for either would be theatre, and a wrong
one teaches the visitor that the message cannot be trusted.

New strings live in `_i18n/de.yml`, `_i18n/en.yml` and `_includes/map-init.html` —
`quota_exhausted`, `quota_exhausted_hint`, `busy`, `busy_hint`. All three files must be
updated together or the string falls back to the German default baked into the JS.

One limitation worth knowing: API Gateway's error responses carry a **single fixed**
allowed origin, because a gateway response runs without the handler and cannot consult the
allow-list. It is set to the canonical site origin, so an **Amplify preview** hitting a
limit still gets an opaque failure unless the backend's `ErrorResponseAllowedOrigin`
parameter is overridden for that environment.

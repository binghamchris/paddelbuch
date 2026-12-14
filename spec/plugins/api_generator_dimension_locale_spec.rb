# frozen_string_literal: true

require 'spec_helper'
require 'tmpdir'
require 'json'

# The dimension type data holds one row per slug and locale (Contentful
# returns each type once per locale). The English API file must carry the
# English row's text, the German file the German row's: before the fix the
# generator kept the first row per slug (German) for both files, so
# `*types-en.json` served German descriptions (language review, part D).
#
# The files keep the legacy Gatsby-compatible shape: same keys, same order.
RSpec.describe 'ApiGenerator dimension tables: one locale per file' do
  let(:tmpdir) { Dir.mktmpdir }
  let(:site) do
    config = Jekyll.configuration(
      'source' => tmpdir,
      'destination' => File.join(tmpdir, '_site'),
      'quiet' => true
    )
    Jekyll::Site.new(config)
  end

  after { FileUtils.remove_entry(tmpdir) }

  def rich_text(text)
    JSON.generate('nodeType' => 'document', 'data' => {}, 'content' => [
      { 'nodeType' => 'paragraph', 'data' => {}, 'content' => [
        { 'nodeType' => 'text', 'value' => text, 'marks' => [], 'data' => {} }
      ] }
    ])
  end

  def type_row(slug, locale, description, extra = {})
    {
      'slug' => slug, 'locale' => locale,
      'name_de' => "#{slug} de", 'name_en' => "#{slug} en",
      'createdAt' => '2023-01-01T00:00:00Z', 'updatedAt' => '2023-06-01T00:00:00Z',
      '_raw_description' => rich_text(description)
    }.merge(extra)
  end

  let(:tip_rows) do
    [
      type_row('swiss-canoe-tip', 'de', 'Swiss Canoe stuft diesen Ort als einen der besten Plätze ein.'),
      type_row('swiss-canoe-tip', 'en', 'Swiss Canoe rate this spot as one of the best on this lake or river.'),
      type_row('eco-tip', 'de', 'Besonders umweltfreundlich.'),
      type_row('eco-tip', 'en', 'Especially eco-friendly.')
    ]
  end

  let(:craft_rows) do
    [
      type_row('hardshell', 'de', 'Wasserfahrzeuge mit einer starren Aussenhülle.'),
      type_row('hardshell', 'en', 'Paddle craft with a rigid hull.'),
      # A slug with only a German row still appears in both files.
      type_row('only-german', 'de', 'Nur Deutsch.')
    ]
  end

  let(:license_rows) do
    [
      { 'slug' => 'cc-by', 'locale' => 'de', 'name_de' => 'CC BY 4.0', 'name_en' => 'CC BY 4.0',
        'createdAt' => '2023-01-01T00:00:00Z', 'updatedAt' => '2023-06-01T00:00:00Z',
        'summaryUrl' => 'https://creativecommons.org/licenses/by/4.0/deed.de',
        'fullTextUrl' => 'https://creativecommons.org/licenses/by/4.0/legalcode.de' },
      { 'slug' => 'cc-by', 'locale' => 'en', 'name_de' => 'CC BY 4.0', 'name_en' => 'CC BY 4.0',
        'createdAt' => '2023-01-01T00:00:00Z', 'updatedAt' => '2023-06-01T00:00:00Z',
        'summaryUrl' => 'https://creativecommons.org/licenses/by/4.0/deed.en',
        'fullTextUrl' => 'https://creativecommons.org/licenses/by/4.0/legalcode.en' }
    ]
  end

  let(:pages) do
    %w[spots obstacles notices protected_areas waterways].each { |k| site.data[k] = [] }
    site.data['types'] = {
      'spot_tip_types' => tip_rows,
      'paddle_craft_types' => craft_rows,
      'data_license_types' => license_rows
    }
    Jekyll::ApiGenerator.new.generate(site)
    site.pages
  end

  def parse(name)
    page = pages.find { |p| p.name == name }
    raise "#{name} not generated" unless page

    JSON.parse(page.content)
  end

  def description_text(entry)
    JSON.parse(entry['description']['raw'])['content'][0]['content'][0]['value']
  end

  it 'writes the English description to the English file and the German one to the German file' do
    de = parse('spottiptypes-de.json').to_h { |e| [e['slug'], description_text(e)] }
    en = parse('spottiptypes-en.json').to_h { |e| [e['slug'], description_text(e)] }

    expect(de['swiss-canoe-tip']).to start_with('Swiss Canoe stuft')
    expect(en['swiss-canoe-tip']).to start_with('Swiss Canoe rate')
    expect(de['eco-tip']).to eq('Besonders umweltfreundlich.')
    expect(en['eco-tip']).to eq('Especially eco-friendly.')
  end

  it 'differs between the locales exactly where the source rows differ (random rows)' do
    property_of {
      slugs = Array.new(range(1, 6)) { |i| "type-#{i}-#{sized(5) { string(:lower) }}" }.uniq
      slugs.map do |slug|
        de_text = "de #{sized(range(3, 20)) { string(:alpha) }}"
        en_text = boolean ? de_text : "en #{sized(range(3, 20)) { string(:alpha) }}"
        [slug, de_text, en_text, boolean]
      end
    }.check(50) { |specs|
      # English row first or German row first: the file locale decides, not the order.
      rows = specs.flat_map do |slug, de_text, en_text, de_first|
        pair = [type_row(slug, 'de', de_text), type_row(slug, 'en', en_text)]
        de_first ? pair : pair.reverse
      end
      site.pages.clear
      %w[spots obstacles notices protected_areas waterways].each { |k| site.data[k] = [] }
      site.data['types'] = { 'paddle_craft_types' => rows }
      Jekyll::ApiGenerator.new.generate(site)
      files = %w[de en].to_h do |locale|
        page = site.pages.find { |p| p.name == "paddlecrafttypes-#{locale}.json" }
        [locale, JSON.parse(page.content).to_h { |e| [e['slug'], description_text(e)] }]
      end

      rows.group_by { |r| r['slug'] }.each do |slug, by_slug|
        source = by_slug.to_h { |r| [r['locale'], JSON.parse(r['_raw_description'])['content'][0]['content'][0]['value']] }
        expect(files['de'][slug]).to eq(source['de'])
        expect(files['en'][slug]).to eq(source['en'])
        expect(files['de'][slug] == files['en'][slug]).to eq(source['de'] == source['en'])
      end
    }
  end

  it 'falls back to the only row of a slug that has no row in the file locale' do
    en = parse('paddlecrafttypes-en.json').to_h { |e| [e['slug'], description_text(e)] }
    expect(en['only-german']).to eq('Nur Deutsch.')
    expect(en['hardshell']).to eq('Paddle craft with a rigid hull.')
  end

  it 'takes summaryUrl and fullTextUrl from the row of the file locale' do
    expect(parse('datalicensetypes-de.json').first['summaryUrl']).to end_with('deed.de')
    expect(parse('datalicensetypes-en.json').first['summaryUrl']).to end_with('deed.en')
  end

  it 'keeps the legacy shape: the same keys in the same order in both files' do
    {
      'spottiptypes' => %w[slug node_locale createdAt updatedAt name description],
      'paddlecrafttypes' => %w[slug node_locale createdAt updatedAt name description],
      'datalicensetypes' => %w[slug node_locale createdAt updatedAt name summaryUrl fullTextUrl]
    }.each do |table, keys|
      %w[de en].each do |locale|
        parse("#{table}-#{locale}.json").each do |entry|
          expect(entry.keys).to eq(keys), "#{table}-#{locale}.json: #{entry.keys.inspect}"
          expect(entry['node_locale']).to eq(locale)
        end
      end
    end
  end

  it 'lists every slug once per file, sorted by slug' do
    %w[de en].each do |locale|
      slugs = parse("paddlecrafttypes-#{locale}.json").map { |e| e['slug'] }
      expect(slugs).to eq(%w[hardshell only-german])
    end
  end
end

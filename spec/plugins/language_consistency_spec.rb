# frozen_string_literal: true

require 'spec_helper'
require 'liquid'
require 'yaml'
require_relative '../../_plugins/name_sort'

# The owner's language rules (docs/glossary.md) on the Ruby side: Liquid date
# filters, the icon alt texts the collection generator copies from _i18n, the
# alphabetical order of waterway lists and the plain-text meta description.
RSpec.describe 'Language consistency (Ruby side)' do
  ROOT_DIR = File.expand_path('../..', __dir__)
  I18N_FILES = %w[de en].to_h { |l| [l, YAML.safe_load(File.read(File.join(ROOT_DIR, '_i18n', "#{l}.yml")))] }
  MONTHS = {
    'de' => %w[Jan Feb Mär Apr Mai Jun Jul Aug Sep Okt Nov Dez],
    'en' => %w[Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec]
  }.freeze

  describe 'dates: DD MMM YYYY everywhere' do
    def filter_for(lang)
      site = Struct.new(:config).new({ 'lang' => lang })
      context = Liquid::Context.new({}, {}, { site: site })
      Class.new do
        include Jekyll::LocaleFilter
        def initialize(ctx) = @context = ctx
      end.new(context)
    end

    it 'localized_date gives DD MMM YYYY for every format type, with the locale month names' do
      property_of {
        [Date.new(range(1990, 2040), range(1, 12), range(1, 28)), choose('de', 'en'), choose(nil, 'short', 'long', 'unknown')]
      }.check(200) { |date, lang, type|
        out = filter_for(lang).localized_date(date.iso8601, type)
        expect(out).to match(/\A\d{2} (#{MONTHS[lang].join('|')}) \d{4}\z/), "#{lang} #{type.inspect}: #{out}"
        expect(out).to eq(format('%02d %s %d', date.day, MONTHS[lang][date.month - 1], date.year))
      }
    end

    it 'localized_datetime starts with DD MMM YYYY and adds the time' do
      property_of {
        [Time.utc(range(1990, 2040), range(1, 12), range(1, 28), range(0, 23), range(0, 59)), choose('de', 'en'),
         choose(nil, 'short', 'long', 'notice_updated')]
      }.check(200) { |time, lang, type|
        out = filter_for(lang).localized_datetime(time.iso8601, type)
        expect(out).to match(/\A\d{2} (#{MONTHS[lang].join('|')}) \d{4}( (um|at))? \d{2}:\d{2}\z/), out
      }
    end

    it '_i18n date.format and date.format_long are DD MMM YYYY in both locales' do
      %w[de en].each do |lang|
        expect(I18N_FILES[lang]['date']['format']).to eq('%d %b %Y')
        expect(I18N_FILES[lang]['date']['format_long']).to eq('%d %b %Y')
      end
    end
  end

  describe 'spot icon alt texts are copies of _i18n spot_icons.*' do
    it 'SPOT_ICON_MAP and NO_ENTRY_ICON_ALT equal the i18n values' do
      Jekyll::CollectionGenerator::SPOT_ICON_MAP.each do |slug, entry|
        expect(entry[:alt_de]).to eq(I18N_FILES['de']['spot_icons'][entry[:i18n_key]]), slug
        expect(entry[:alt_en]).to eq(I18N_FILES['en']['spot_icons'][entry[:i18n_key]]), slug
      end
      %w[de en].each do |lang|
        expect(Jekyll::CollectionGenerator::NO_ENTRY_ICON_ALT[lang]).to eq(I18N_FILES[lang]['spot_icons']['no_entry'])
      end
    end
  end

  describe 'alphabetical order with umlauts (NameSort)' do
    it 'sorts Ä, Ö, Ü with A, O, U instead of after Z' do
      names = %w[Zürichsee Ägerisee Greifensee Göscheneralpsee Rotsee Räterichsbodensee Aare]
      expect(names.sort_by { |n| NameSort.key(n) })
        .to eq(%w[Aare Ägerisee Göscheneralpsee Greifensee Räterichsbodensee Rotsee Zürichsee])
    end

    it 'orders any names by their letters without diacritics (random names)' do
      letters = %w[a b c o u z ä ö ü é è]
      property_of {
        Array.new(range(2, 12)) { Array.new(range(1, 6)) { choose(*letters) }.join.capitalize }
      }.check(200) { |names|
        sorted = names.sort_by { |n| NameSort.key(n) }
        folded = sorted.map { |n| n.unicode_normalize(:nfd).gsub(/\p{Mn}/, '').downcase }
        expect(folded).to eq(folded.sort)
      }
    end

    it 'is used by every waterway list and menu sort' do
      %w[_plugins/waterway_filters.rb _plugins/precompute_generator.rb].each do |file|
        src = File.read(File.join(ROOT_DIR, file))
        expect(src).not_to match(/sort_by \{ \|w\| w\['name'\]\.to_s\.downcase \}/), file
        expect(src).to include("NameSort.key(w['name'])"), file
      end
    end
  end

  describe 'meta description from rich text' do
    ASSIGN = File.read(File.join(ROOT_DIR, '_includes', 'resolve-meta.html'))[/\{% assign _meta_description = [^%]*%\}/]

    def meta_description(html)
      Liquid::Template.parse(ASSIGN + '{{ _meta_description }}').render('_resolved_description' => html)
    end

    it 'keeps a space between paragraphs and lines ("Hafen. Begrenzte", not "Hafen.Begrenzte")' do
      expect(meta_description('<p>Eine Bootsrampe neben einem kleinen Hafen.</p><p>Begrenzte Parkplätze.</p>'))
        .to eq('Eine Bootsrampe neben einem kleinen Hafen. Begrenzte Parkplätze.')
      expect(meta_description('<p>Erste Zeile.<br>Zweite Zeile.</p>')).to eq('Erste Zeile. Zweite Zeile.')
    end

    it 'never joins two sentences of separate paragraphs (random paragraphs)' do
      property_of {
        Array.new(range(2, 4)) { "#{sized(range(3, 8)) { string(:alpha) }}." }
      }.check(100) { |paragraphs|
        out = meta_description(paragraphs.map { |p| "<p>#{p}</p>" }.join)
        expect(out).not_to match(/\.[A-Za-z]/)
      }
    end
  end

  describe "no 'ß' in repo text (Swiss German)" do
    it 'in _i18n, templates, pages and plugins' do
      files = Dir.glob(File.join(ROOT_DIR, '{_i18n/*.yml,_includes/**/*.html,_layouts/**/*.html,*.html,offene-daten/**/*.html,gewaesser/**/*.html,_plugins/**/*.rb}'))
      expect(files).not_to be_empty
      # No /i: Unicode case folding makes /ß/i match "ss".
      offenders = files.select { |f| File.read(f, encoding: 'UTF-8') =~ /ß|\\u00[dD][fF]|&szlig;|&#223;|&#x[dD][fF];/ }
      expect(offenders.map { |f| f.sub("#{ROOT_DIR}/", '') }).to eq([])
    end
  end
end

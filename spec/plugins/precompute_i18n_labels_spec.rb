# frozen_string_literal: true

require 'spec_helper'
require 'tmpdir'
require 'json'
require_relative '../../_plugins/name_sort'

# PrecomputeGenerator reads the filter and layer labels from _i18n and the
# spot type names from the spot type data (PR #190, language consistency).
# precompute_generator_spec.rb checks the happy path against the real _i18n
# files; this file covers the branches around it: which type rows count, blank
# names, a missing key, and an unreadable _i18n file.
RSpec.describe 'PrecomputeGenerator: labels from _i18n and the type data' do
  let(:tmpdir) { Dir.mktmpdir }

  after { FileUtils.remove_entry(tmpdir) }

  def site_for(lang, i18n_yaml: nil, spot_types: [])
    FileUtils.mkdir_p(File.join(tmpdir, '_i18n'))
    File.write(File.join(tmpdir, '_i18n', "#{lang}.yml"), i18n_yaml) if i18n_yaml
    site = Jekyll::Site.new(Jekyll.configuration(
      'source' => tmpdir, 'destination' => File.join(tmpdir, '_site'),
      'lang' => lang, 'default_lang' => 'de', 'quiet' => true
    ))
    site.data['waterways'] = []
    site.data['static_pages'] = []
    site.data['types'] = { 'paddle_craft_types' => [], 'protected_area_types' => [], 'spot_types' => spot_types }
    Jekyll::PrecomputeGenerator.new.generate(site)
    site
  end

  def row(slug, locale, de, en)
    { 'slug' => slug, 'locale' => locale, 'name_de' => de, 'name_en' => en }
  end

  def spot_type_names(site)
    JSON.parse(site.data['layer_control_config_json'])['spotTypeNames']
  end

  describe 'spotTypeNames in #layer-control-config' do
    it 'carries the name of the page locale for each spot type slug' do
      rows = [
        row('rasthalte', 'de', 'Rasthalte', 'Rest Stop'),
        row('rasthalte', 'en', 'Rasthalte', 'Rest Stop'),
        row('notauswasserungsstelle', 'en', 'Notauswasserungsstelle', 'Emergency Landing')
      ]
      expect(spot_type_names(site_for('en', spot_types: rows)))
        .to eq('rasthalte' => 'Rest Stop', 'notauswasserungsstelle' => 'Emergency Landing')
      expect(spot_type_names(site_for('de', spot_types: rows))).to eq('rasthalte' => 'Rasthalte')
    end

    it 'takes name_<locale>, not name_de, for an English page' do
      names = spot_type_names(site_for('en', spot_types: [row('nur-einstieg', 'en', 'Nur Einstieg', 'Entry Only')]))
      expect(names).to eq('nur-einstieg' => 'Entry Only')
    end

    it 'ignores rows of the other locale' do
      names = spot_type_names(site_for('en', spot_types: [row('nur-ausstieg', 'de', 'Nur Ausstieg', 'Exit Only')]))
      expect(names).to eq({})
    end

    it 'also takes a row without a locale' do
      rows = [{ 'slug' => 'nur-ausstieg', 'name_en' => 'Exit Only', 'name_de' => 'Nur Ausstieg' }]
      expect(spot_type_names(site_for('en', spot_types: rows))).to eq('nur-ausstieg' => 'Exit Only')
    end

    it 'leaves out a type with a nil, empty or blank name, so the popup uses its fallback table' do
      rows = [
        row('einstieg-ausstieg', 'en', nil, nil),
        row('nur-einstieg', 'en', nil, ''),
        row('nur-ausstieg', 'en', nil, '   '),
        row('rasthalte', 'en', nil, 'Rest Stop')
      ]
      expect(spot_type_names(site_for('en', spot_types: rows))).to eq('rasthalte' => 'Rest Stop')
    end

    it 'is an empty object when the site has no spot type data' do
      expect(spot_type_names(site_for('en'))).to eq({})
    end
  end

  describe 'filter and layer labels' do
    let(:i18n_yaml) do
      <<~YAML
        spot_types:
          entry_exit: "Label A"
          rest: "Label D"
        layers:
          event_notices: "Layer B"
      YAML
    end

    def map_config(site)
      JSON.parse(site.data['map_data_config_json'])
    end

    def spot_options(site)
      map_config(site)['dimensionConfigs'][0]['options']
    end

    it 'reads each label from the _i18n file of the page locale, in the display order' do
      options = spot_options(site_for('de', i18n_yaml: i18n_yaml))
      expect(options.map { |o| o['slug'] }).to eq(%w[einstieg-ausstieg nur-einstieg nur-ausstieg rasthalte notauswasserungsstelle])
      expect(options.find { |o| o['slug'] == 'einstieg-ausstieg' }['label']).to eq('Label A')
      expect(options.find { |o| o['slug'] == 'rasthalte' }['label']).to eq('Label D')
      expect(map_config(site_for('de', i18n_yaml: i18n_yaml))['layerLabels']['eventNotices']).to eq('Layer B')
    end

    it 'shows the slug for a spot type that has no _i18n key' do
      options = spot_options(site_for('de', i18n_yaml: i18n_yaml))
      expect(options.find { |o| o['slug'] == 'nur-einstieg' }['label']).to eq('nur-einstieg')
      expect(options.find { |o| o['slug'] == 'notauswasserungsstelle' }['label']).to eq('notauswasserungsstelle')
    end

    it 'builds the site, with slugs as labels, when the _i18n file is not valid YAML' do
      site = nil
      expect { site = site_for('de', i18n_yaml: "spot_types: [unclosed\n  : :") }.not_to raise_error
      expect(spot_options(site).map { |o| o['label'] }).to eq(spot_options(site).map { |o| o['slug'] })
    end

    it 'builds the site when the _i18n file holds a list instead of a mapping' do
      site = nil
      expect { site = site_for('de', i18n_yaml: "- a\n- b\n") }.not_to raise_error
      expect(spot_options(site).map { |o| o['label'] }).to eq(spot_options(site).map { |o| o['slug'] })
    end

    it 'builds the site when there is no _i18n file' do
      site = nil
      expect { site = site_for('de') }.not_to raise_error
      expect(spot_options(site).map { |o| o['label'] }).to eq(spot_options(site).map { |o| o['slug'] })
    end
  end

  describe 'NameSort.key' do
    it 'is case-insensitive and ignores diacritics' do
      expect(NameSort.key('Ägerisee').first).to eq('agerisee')
      expect(NameSort.key('ZÜRICHSEE').first).to eq('zurichsee')
      expect(NameSort.key(nil)).to eq(['', ''])
    end

    it 'breaks a tie between names that fold equal by the original spelling, whatever the input order' do
      expect(['Äa', 'Aa', 'äa'].sort_by { |n| NameSort.key(n) }).to eq(['Aa', 'Äa', 'äa'])
      expect(['äa', 'Äa', 'Aa'].sort_by { |n| NameSort.key(n) }).to eq(['Aa', 'Äa', 'äa'])
    end
  end

  describe 'navigation lists sorted with umlauts (NameSort)' do
    def lake(name, area)
      { 'locale' => 'de', 'name' => name, 'slug' => name.downcase, 'paddlingEnvironmentType_slug' => 'see',
        'showInMenu' => true, 'navigableByPaddlers' => true, 'area' => area }
    end

    def river(name, length)
      { 'locale' => 'de', 'name' => name, 'slug' => name.downcase, 'paddlingEnvironmentType_slug' => 'fluss',
        'showInMenu' => true, 'navigableByPaddlers' => true, 'length' => length }
    end

    def nav_for(waterways)
      site = Jekyll::Site.new(Jekyll.configuration(
        'source' => tmpdir, 'destination' => File.join(tmpdir, '_site'), 'lang' => 'de', 'default_lang' => 'de', 'quiet' => true
      ))
      site.data['waterways'] = waterways
      site.data['static_pages'] = []
      site.data['types'] = {}
      Jekyll::PrecomputeGenerator.new.generate(site)
      site.data
    end

    it 'puts Ägerisee after Aare and before Zürichsee in the lakes menu' do
      data = nav_for([lake('Zürichsee', 90), lake('Ägerisee', 7), lake('Aare-See', 5)])
      expect(data['nav_top_lakes'].map { |w| w['name'] }).to eq(%w[Aare-See Ägerisee Zürichsee])
    end

    it 'puts Ürnerboden after Thur and before Zihl in the rivers menu' do
      data = nav_for([river('Zihl', 9), river('Ürnerboden', 8), river('Thur', 7)])
      expect(data['nav_top_rivers'].map { |w| w['name'] }).to eq(%w[Thur Ürnerboden Zihl])
    end
  end
end

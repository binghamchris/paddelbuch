# frozen_string_literal: true

require 'spec_helper'

# C17: spot pages list the obstacles they are the portage exit / re-entry of.
# build_portage_roles_by_spot is the reverse of resolve_obstacle_spots and uses
# the same rule (portage_spots_for), so the obstacle page and the spot page agree.
RSpec.describe 'CollectionGenerator portage roles by spot' do
  let(:generator) { Jekyll::CollectionGenerator.new }

  def spot(slug, type)
    { 'slug' => slug, 'name' => slug.upcase, 'spotType_slug' => type, 'locale' => 'de' }
  end

  def obstacle(slug, spots, extra = {})
    { 'slug' => slug, 'name' => "Obstacle #{slug}", 'locale' => 'de', 'spots' => spots,
      'waterway_slug' => 'aare' }.merge(extra)
  end

  def setup_generator(spots, excluded: [])
    generator.instance_variable_set(:@locale_spots_by_slug, spots.to_h { |s| [s['slug'], s] })
    generator.instance_variable_set(:@excluded_waterway_slugs, Set.new(excluded))
  end

  let(:spots) do
    [spot('out', 'nur-ausstieg'), spot('out2', 'nur-ausstieg'), spot('in', 'nur-einstieg'),
     spot('both', 'einstieg-ausstieg'), spot('lonely', 'nur-ausstieg')]
  end

  def roles(obstacles, locale = 'de')
    generator.send(:build_portage_roles_by_spot, obstacles, locale)
  end

  it 'maps an exit spot and a re-entry spot to the obstacle with their role' do
    setup_generator(spots)
    r = roles([obstacle('o1', %w[out in])])
    expect(r['out']['exit']).to eq([{ 'name' => 'Obstacle o1', 'slug' => 'o1' }])
    expect(r['out']['reentry']).to be_empty
    expect(r['in']['reentry']).to eq([{ 'name' => 'Obstacle o1', 'slug' => 'o1' }])
    expect(r['in']['exit']).to be_empty
  end

  it 'lists several obstacles for one spot, sorted by name' do
    setup_generator(spots)
    r = roles([obstacle('b', %w[out]), obstacle('a', %w[out in]), obstacle('c', %w[out])])
    expect(r['out']['exit'].map { |o| o['slug'] }).to eq(%w[a b c])
    expect(r['in']['reentry'].map { |o| o['slug'] }).to eq(%w[a])
  end

  it 'gives no role to spots no obstacle links to, or that are neither exit nor re-entry' do
    setup_generator(spots)
    r = roles([obstacle('o1', %w[both out])])
    expect(r.key?('lonely')).to be(false)
    expect(r.key?('both')).to be(false)
  end

  it 'uses the first exit spot only, like the obstacle page does' do
    setup_generator(spots)
    r = roles([obstacle('o1', %w[out out2])])
    expect(r['out']['exit'].size).to eq(1)
    expect(r.key?('out2')).to be(false)
    doc = Struct.new(:data).new({})
    generator.send(:resolve_obstacle_spots, doc, obstacle('o1', %w[out out2]), nil, 'de')
    expect(doc.data['exitSpot_slug']).to eq('out')
  end

  it 'ignores obstacles of another locale, without a slug, or on an excluded waterway' do
    setup_generator(spots, excluded: ['wild'])
    r = roles([obstacle('en-one', %w[out], 'locale' => 'en'),
               obstacle('', %w[out]),
               obstacle('wild-one', %w[out], 'waterway_slug' => 'wild')])
    expect(r.key?('out')).to be(false)
  end

  it 'sorts a nameless obstacle first without raising, and keeps equal names' do
    setup_generator(spots)
    r = roles([obstacle('n1', %w[out], 'name' => nil), obstacle('b', %w[out], 'name' => 'B'),
               obstacle('b2', %w[out], 'name' => 'B')])
    expect(r['out']['exit'].map { |o| o['slug'] }.first).to eq('n1')
    expect(r['out']['exit'].map { |o| o['slug'] }).to contain_exactly('n1', 'b', 'b2')
  end

  it 'gives the same obstacle to an exit spot and a re-entry spot at once' do
    setup_generator(spots)
    r = roles([obstacle('o1', %w[in out])])
    expect(r['out']['exit'].map { |o| o['slug'] }).to eq(['o1'])
    expect(r['in']['reentry'].map { |o| o['slug'] }).to eq(['o1'])
  end

  it 'copes with no spot lookup at all (nil): no roles, no error' do
    generator.instance_variable_set(:@locale_spots_by_slug, nil)
    generator.instance_variable_set(:@excluded_waterway_slugs, Set.new)
    expect(roles([obstacle('o1', %w[out in])]).keys).to be_empty
  end

  it 'finds no spots when there are none for the locale (obstacle page and reverse index agree)' do
    setup_generator([])
    expect(roles([obstacle('o1', %w[out in])]).keys).to be_empty
    doc = Struct.new(:data).new({})
    generator.send(:resolve_obstacle_spots, doc, obstacle('o1', %w[out in]), nil, 'de')
    expect(doc.data).to be_empty
  end

  it 'ignores linked slugs that are not spots of this locale' do
    setup_generator(spots)
    expect(roles([obstacle('o1', %w[nope])]).keys).to be_empty
  end

  it 'returns no roles when there are no obstacles' do
    setup_generator(spots)
    expect(roles(nil)).to be_empty
    expect(roles([])).to be_empty
  end

  it 'puts the roles into the spot document, only the ones that exist' do
    setup_generator(spots)
    generator.instance_variable_set(:@portage_roles_by_spot, roles([obstacle('o1', %w[out])]))
    generator.instance_variable_set(:@type_lookup, {})
    generator.instance_variable_set(:@waterway_lookup, {})
    generator.instance_variable_set(:@craft_type_lookup, {})
    generator.instance_variable_set(:@spot_tip_type_lookup, {})
    doc = Struct.new(:data).new({})
    generator.send(:precompute_spot_fields, doc, spots.first, 'de')
    expect(doc.data['portage_exit_for']).to eq([{ 'name' => 'Obstacle o1', 'slug' => 'o1' }])
    expect(doc.data).not_to have_key('portage_reentry_for')

    doc2 = Struct.new(:data).new({})
    generator.send(:precompute_spot_fields, doc2, spots.last, 'de')
    expect(doc2.data).not_to have_key('portage_exit_for')
    expect(doc2.data).not_to have_key('portage_reentry_for')
  end
end

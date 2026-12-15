# frozen_string_literal: true

require 'spec_helper'
require 'liquid'

# C17, template side: the two rows of _includes/spot-detail-content.html that
# list the obstacles a spot is the portage exit / re-entry of. The built-site
# Jest test cannot reach the cases the Contentful data lacks (several obstacles
# for one spot), so the rows are rendered here with Liquid from the real
# template text.
RSpec.describe 'spot-detail-content portage rows' do
  template = File.read(File.expand_path('../../_includes/spot-detail-content.html', __dir__))
  fragment = template[/<!-- Portage exit \/ re-entry.*?(?=<!-- Last Updated)/m]

  def render(fragment, page, prefix = '')
    # {% t key %} is the i18n plugin's tag; the key stands in for its text here.
    source = fragment.gsub(/\{% t ([\w.]+) %\}/, '[\1]')
    Liquid::Template.parse(source).render('page' => page, 'locale_prefix' => prefix)
  end

  it 'finds the fragment in the template' do
    expect(fragment).to include('portage_exit_for', 'portage_reentry_for')
  end

  it 'writes no row without obstacles (nil, missing or empty list)' do
    [{}, { 'portage_exit_for' => nil }, { 'portage_exit_for' => [], 'portage_reentry_for' => [] }].each do |page|
      expect(render(fragment, page)).not_to include('<tr>')
    end
  end

  it 'writes only the exit row when only the exit list is set' do
    html = render(fragment, 'portage_exit_for' => [{ 'name' => 'Weir', 'slug' => 'weir' }])
    expect(html.scan('<tr>').size).to eq(1)
    expect(html).to include('[obstacles.portage_exit_for]', 'href="/hindernisse/weir/">Weir</a>')
    expect(html).not_to include('portage_reentry_for')
  end

  it 'writes only the re-entry row when only the re-entry list is set' do
    html = render(fragment, 'portage_reentry_for' => [{ 'name' => 'Weir', 'slug' => 'weir' }])
    expect(html.scan('<tr>').size).to eq(1)
    expect(html).to include('[obstacles.portage_reentry_for]')
    expect(html).not_to include('portage_exit_for')
  end

  it 'lists several obstacles in order, one link each, separated by <br> but not ended by one' do
    list = [{ 'name' => 'A', 'slug' => 'a' }, { 'name' => 'B', 'slug' => 'b' }, { 'name' => 'C', 'slug' => 'c' }]
    html = render(fragment, 'portage_exit_for' => list)
    expect(html.scan(/<a href="[^"]+">/).size).to eq(3)
    expect(html.scan('<br>').size).to eq(2)
    expect(html.index('>A</a>')).to be < html.index('>B</a>')
    expect(html.index('>B</a>')).to be < html.index('>C</a>')
    expect(html).not_to match(%r{<br>\s*</td>})
  end

  it 'puts the locale prefix in front of the link' do
    html = render(fragment, { 'portage_exit_for' => [{ 'name' => 'Weir', 'slug' => 'weir' }] }, '/en')
    expect(html).to include('href="/en/hindernisse/weir/"')
  end

  it 'escapes the obstacle name, in both rows' do
    %w[portage_exit_for portage_reentry_for].each do |key|
      html = render(fragment, key => [{ 'name' => 'Wehr <b>&</b>', 'slug' => 'wehr' }])
      expect(html).to include('Wehr &lt;b&gt;&amp;&lt;/b&gt;')
      expect(html).not_to include('<b>')
    end
  end

  it 'prefixes the link with the locale in both rows' do
    %w[portage_exit_for portage_reentry_for].each do |key|
      html = render(fragment, { key => [{ 'name' => 'W', 'slug' => 'w' }] }, '/en')
      expect(html).to include('href="/en/hindernisse/w/"')
    end
  end

  it 'an empty list writes no row, in both rows' do
    %w[portage_exit_for portage_reentry_for].each do |key|
      expect(render(fragment, key => [])).not_to include('<tr>')
    end
  end
end

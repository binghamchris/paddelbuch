# frozen_string_literal: true

require 'spec_helper'
require 'liquid'
require 'date'

# C16, C24 and C28, template side: renders the real template text with Liquid
# for the data cases the Contentful data of a build may not contain (portage
# true / false / null / missing, an end date today, in the past, in the future,
# as a timestamp, or missing). `{% t %}` (the i18n plugin's tag) is replaced by
# its key and `{% include detail-note.html ... %}` by its parameters, so these
# examples check which box the page asks for; detail-note.html itself is
# rendered in the last group.
RSpec.describe 'detail note templates' do
  root = File.expand_path('../..', __dir__)
  read = ->(rel) { File.read(File.join(root, rel)) }

  # Parameters of the include become `key=value` text; a variable is written out.
  stub_include = lambda do |source|
    source.gsub(/\{% include detail-note\.html (.*?) %\}/m) do
      args = Regexp.last_match(1).scan(/(\w+)=("[^"]*"|\w+)/).map do |k, v|
        v.start_with?('"') ? "#{k}=#{v.delete('"')}" : "#{k}=<<{{ #{v} }}>>"
      end
      "NOTE(#{args.join(' ')})"
    end
  end

  render = lambda do |source, vars|
    source = stub_include.call(source.gsub(/\{% t ([\w.]+) %\}/, '[\1]'))
    Liquid::Template.parse(source).render(vars)
  end

  describe 'obstacle-detail-content.html (C16)' do
    source = File.read(File.expand_path('../../_includes/obstacle-detail-content.html', __dir__))
    fragment = source[/\{% if obstacle\.isPortagePossible == false %\}.*?(?=<!-- Obstacle Details Table)/m]

    it 'finds the portage box block' do
      expect(fragment).not_to be_nil
    end

    it 'false: the danger box with the not-possible texts' do
      out = render.call(fragment, 'obstacle' => { 'isPortagePossible' => false })
      expect(out).to include('variant=danger', '[obstacles.portage_not_possible_title]', '[obstacles.portage_not_possible]')
      expect(out).not_to include('warning')
    end

    it 'null and missing: the warning box with the unknown texts' do
      [{ 'isPortagePossible' => nil }, {}].each do |obstacle|
        out = render.call(fragment, 'obstacle' => obstacle)
        expect(out).to include('variant=warning', '[obstacles.portage_unknown_title]', '[obstacles.portage_unknown]')
        expect(out).not_to include('danger')
      end
    end

    it 'true: no box at all' do
      expect(render.call(fragment, 'obstacle' => { 'isPortagePossible' => true }).strip).to eq('')
    end
  end

  describe 'notice-detail-content.html (C24)' do
    source = File.read(File.expand_path('../../_includes/notice-detail-content.html', __dir__))
    fragment = source[/\{% if notice\.endDate %\}.*?(?=<!-- Full Description)/m]

    box = ->(frag, end_date) { render.call(frag, 'notice' => { 'endDate' => end_date }) }
    let(:today) { Date.today }

    it 'finds the ended box block' do
      expect(fragment).to include('data-notice-ended')
    end

    it 'writes no box without an end date' do
      expect(box.call(fragment, nil).strip).to eq('')
    end

    it 'an end date in the past: box without hidden, variant info, with the end date' do
      out = box.call(fragment, (today - 1).to_s)
      expect(out).to include('variant=info', '[event_notices.ended_title]', 'data-end-date="' + (today - 1).to_s + '"')
      expect(out).not_to include('hidden')
    end

    it 'an end date of today: still active, so the box is hidden' do
      expect(box.call(fragment, today.to_s)).to include('hidden')
    end

    it 'an end date in the future: hidden' do
      expect(box.call(fragment, (today + 30).to_s)).to include('hidden')
    end

    it 'an end date given as a timestamp: its date part is used, same-day end is hidden' do
      out = box.call(fragment, today.to_s + 'T23:59:00+01:00')
      expect(out).to include('data-end-date="' + today.to_s + '"')
      expect(out).to include('hidden')
    end

    it 'an end date given as a Time (as Jekyll data loads it) works too' do
      out = box.call(fragment, Time.now - (3 * 86_400))
      expect(out).to include('data-notice-ended')
      expect(out).not_to include('hidden')
    end
  end

  describe 'detail-note.html (C16, C24, C28)' do
    template = File.read(File.expand_path('../../_includes/detail-note.html', __dir__))
    note = ->(inc) { Liquid::Template.parse(template).render('include' => inc) }

    it 'is a note: role="note", never an alert role, class by variant' do
      out = note.call('variant' => 'danger', 'title' => 'T', 'text' => 'X')
      expect(out).to include('class="alert alert-detail-note alert-detail-note-danger" role="note"')
      expect(out).not_to match(/role="alert"/)
    end

    it 'puts the variant into the class, for each variant' do
      %w[danger warning info].each do |variant|
        out = note.call('variant' => variant, 'title' => 'T', 'text' => 'X')
        expect(out).to include("alert-detail-note-#{variant}\"")
        expect(out.scan('alert-detail-note-').size).to eq(1) # only the variant class
      end
    end

    it 'danger: the triangle; warning: the question circle; info: the circle-i; each decorative' do
      { 'danger' => 'bi-exclamation-triangle-fill', 'warning' => 'bi-question-circle-fill', 'info' => 'bi-info-circle-fill' }.each do |variant, icon|
        out = note.call('variant' => variant, 'title' => 'T', 'text' => 'X')
        expect(out.scan(/<svg/).size).to eq(1)
        expect(out).to include(icon, 'aria-hidden="true"')
        expect(out).to include('class="detail-note-title">T<', 'class="detail-note-text">X<')
      end
    end

    it 'escapes the title and the text' do
      out = note.call('variant' => 'info', 'title' => '<i>T</i>', 'text' => 'a & b')
      expect(out).to include('&lt;i&gt;T&lt;/i&gt;', 'a &amp; b')
      expect(out).not_to include('<i>')
    end

    it 'adds the attrs to the box and nothing when there are none' do
      with = note.call('variant' => 'info', 'title' => 'T', 'text' => 'X', 'attrs' => 'data-notice-ended hidden')
      expect(with).to include('role="note" data-notice-ended hidden>')
      without = note.call('variant' => 'info', 'title' => 'T', 'text' => 'X')
      expect(without).to include('role="note">')
    end
  end
end

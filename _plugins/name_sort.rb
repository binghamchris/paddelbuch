# frozen_string_literal: true

# Alphabetical sort key for display names (waterway lists and menus).
#
# A plain `downcase` sort compares bytes, so names with an umlaut or accent
# (Ägerisee, Göscheneralpsee, Räterichsbodensee) land after "Z". This key
# drops the diacritics before comparing, so "Ä" sorts with "A", as in a
# German or Swiss dictionary. The original name is used as the tie-breaker,
# which keeps the order stable.
module NameSort
  module_function

  # @param name [String, nil]
  # @return [Array(String, String)]
  def key(name)
    text = name.to_s
    folded = text.unicode_normalize(:nfd).gsub(/\p{Mn}/, '').downcase
    [folded, text]
  end
end

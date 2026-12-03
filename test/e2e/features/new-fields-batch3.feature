@new-fields-batch3
Feature: New field types, batch 3 — Address and Ranking

  Covers the builder (palette, settings, persistence, reorder, duplicate), the public viewer
  (widgets, validation, conditions), the Responses surface (table, Excel export, filters) and
  the Ranking analytics for the `address_field` and `ranking_field` types.

  Notes for maintainers
  - Forms are created through GraphQL (unique title per run), so scenarios are independent and
    safe under `parallel: 6` against the shared Postgres.
  - Builder scenarios use the L1 layout and click the rail page, like @field-library.
  - Needs a build that contains the Address and Ranking fields; widgets are addressed by field
    id and button aria-labels (see support/newFieldsBatch3Selectors.ts). Requires the English locale.
  - Neither type is prefillable or gradable, so there are no prefill or quiz scenarios.

  Background:
    Given I sign in with valid credentials

  # ───────────────────────────── Builder ─────────────────────────────

  @field-address @nf3-builder
  Scenario: Address field - add from the palette, choose parts and a default country, settings persist after reload
    When I create a form via GraphQL with the batch 3 fixture "blank builder"
    And I open the collaborative builder
    And I click the rail page "New Fields"
    And I add the batch 3 palette field "address"
    And I open the settings of the newest field
    And I set the new-fields setting "label" to "Delivery Address E2E"
    And I set the new-fields setting "hint" to "Where should we send it"
    And I hide the address part "line2" in the field settings
    And I hide the address part "state" in the field settings
    And I require the address part "postal-code" in the field settings
    And I do not require the address part "country" in the field settings
    And I set the address default country to "India"
    And I turn on the required setting
    And I save the field settings
    And I reload the collaborative builder page
    Then the collaborative builder should load successfully
    When I click the JSON tab in the sidebar
    Then I should see the JSON schema preview
    And the persisted schema should contain a "address_field" field labelled "Delivery Address E2E" with:
      | hint                | Where should we send it           |
      | shownParts          | line1,city,postalCode,country     |
      | requiredParts       | line1,city,postalCode             |
      | defaultCountry      | India                             |
      | validation.required | true                              |

  @field-ranking @nf3-builder
  Scenario: Ranking field - add from the palette, edit the options, settings persist after reload
    When I create a form via GraphQL with the batch 3 fixture "blank builder"
    And I open the collaborative builder
    And I click the rail page "New Fields"
    And I add the batch 3 palette field "ranking"
    And I open the settings of the newest field
    And I set the new-fields setting "label" to "Team Colour E2E"
    And I set the ranking option 1 to "Red"
    And I set the ranking option 2 to "Green"
    And I set the ranking option 3 to "Blue"
    And I add the ranking option "Yellow"
    And I turn on the required setting
    And I save the field settings
    And I reload the collaborative builder page
    Then the collaborative builder should load successfully
    When I click the JSON tab in the sidebar
    Then I should see the JSON schema preview
    And the persisted schema should contain a "ranking_field" field labelled "Team Colour E2E" with:
      | options             | Red,Green,Blue,Yellow |
      | validation.required | true                  |

  @field-address @field-ranking @nf3-builder
  Scenario: Address parts config and Ranking options survive reordering and duplicating the fields
    When I create a form via GraphQL with the batch 3 fixture "reorder"
    And I open the collaborative builder
    And I click the rail page "New Fields"
    And I move the builder field "nf3-address" down
    And I duplicate the builder field "nf3-address"
    And I duplicate the builder field "nf3-ranking"
    And I wait for the builder changes to sync
    And I click the JSON tab in the sidebar
    Then I should see the JSON schema preview
    And the persisted schema should list field "nf3-ranking" before field "nf3-address"
    And the persisted schema should contain 2 "address_field" fields all with:
      | shownParts     | line1,city,postalCode,country |
      | requiredParts  | line1,city                    |
      | defaultCountry | India                         |
    And the persisted schema should contain 2 "ranking_field" fields all with:
      | options | Red,Green,Blue |

  # ───────────────────────────── Address field (viewer) ─────────────────────────────

  @field-address @nf3-viewer
  Scenario: Address field blocks submit until every required part is filled, then submits
    When I create a form via GraphQL with the batch 3 fixture "address required parts"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    When I fill the viewer address field "nf3-address" part "line1" with "12 Anna Salai"
    And I leave the viewer address field "nf3-address"
    And I submit the new-fields form
    Then the new-fields form should be blocked by a validation error
    And the batch 3 form should show the validation message "Home Address is missing the city"
    When I fill the viewer address field "nf3-address" part "city" with "Chennai"
    And I fill the viewer address field "nf3-address" part "country" with "India"
    And I leave the viewer address field "nf3-address"
    And I submit the new-fields form
    Then the new-fields form should be submitted

  @field-address @nf3-viewer
  Scenario: Address field only shows the chosen parts and stores only those, trimmed
    When I create a form via GraphQL with the batch 3 fixture "address hidden parts"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    And the viewer address field "nf3-address" should show exactly 2 boxes
    And the viewer address field "nf3-address" should not show the part "state"
    And the viewer address field "nf3-address" should not show the part "country"
    When I fill the viewer address field "nf3-address" part "line1" with "  7 Lake Road  "
    And I fill the viewer address field "nf3-address" part "city" with "Madurai"
    And I leave the viewer address field "nf3-address"
    And I submit the new-fields form
    Then the new-fields form should be submitted
    And the stored address of "nf3-address" should be exactly:
      | line1 | 7 Lake Road |
      | city  | Madurai     |

  @field-address @nf3-viewer
  Scenario: Address default country is pre-filled and stored once the respondent starts the address
    When I create a form via GraphQL with the batch 3 fixture "address default country"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    And the viewer address field "nf3-address" part "country" should contain "India"
    When I fill the viewer address field "nf3-address" part "line1" with "5 Park Street"
    And I leave the viewer address field "nf3-address"
    And I submit the new-fields form
    Then the new-fields form should be submitted
    And the stored address of "nf3-address" should be exactly:
      | line1   | 5 Park Street |
      | country | India         |

  # ───────────────────────────── Ranking field (viewer) ─────────────────────────────

  @field-ranking @nf3-viewer
  Scenario: Ranking field - the move up and move down buttons reorder the options and announce each move
    When I create a form via GraphQL with the batch 3 fixture "ranking"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    And the viewer ranking field "nf3-ranking" should show as not ranked yet
    And the viewer ranking field "nf3-ranking" should list "Alpha > Beta > Gamma"
    When I move option "Gamma" up on the viewer ranking field "nf3-ranking"
    Then the viewer ranking field "nf3-ranking" should announce "Gamma moved to position 2 of 3."
    When I move option "Gamma" up on the viewer ranking field "nf3-ranking"
    Then the viewer ranking field "nf3-ranking" should list "Gamma > Alpha > Beta"
    When I submit the new-fields form
    Then the new-fields form should be submitted
    And the stored ranking of "nf3-ranking" should be "Gamma > Alpha > Beta"

  @field-ranking @nf3-viewer
  Scenario: Ranking field can be ranked with the keyboard alone and focus follows the moved row
    When I create a form via GraphQL with the batch 3 fixture "ranking"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    When I press "Enter" on the viewer ranking button "Move Alpha down" of field "nf3-ranking"
    Then the viewer ranking field "nf3-ranking" should list "Beta > Alpha > Gamma"
    And the viewer ranking button "Move Alpha down" of field "nf3-ranking" should be focused
    When I press "Space" on the focused viewer ranking button
    Then the viewer ranking field "nf3-ranking" should list "Beta > Gamma > Alpha"
    And the viewer ranking button "Move Alpha up" of field "nf3-ranking" should be focused
    When I submit the new-fields form
    Then the new-fields form should be submitted
    And the stored ranking of "nf3-ranking" should be "Beta > Gamma > Alpha"

  @field-ranking @nf3-viewer
  Scenario: Ranking field - dragging a row onto another reorders the options
    When I create a form via GraphQL with the batch 3 fixture "ranking"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    When I drag the viewer ranking option "Gamma" onto "Alpha" in field "nf3-ranking"
    Then the viewer ranking field "nf3-ranking" should list "Gamma > Alpha > Beta"
    When I submit the new-fields form
    Then the new-fields form should be submitted
    And the stored ranking of "nf3-ranking" should be "Gamma > Alpha > Beta"

  @field-ranking @nf3-viewer
  Scenario: Ranking field - keeping the listed order stores the full ranking
    When I create a form via GraphQL with the batch 3 fixture "ranking"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    When I keep the listed order on the viewer ranking field "nf3-ranking"
    And I submit the new-fields form
    Then the new-fields form should be submitted
    And the stored ranking of "nf3-ranking" should be "Alpha > Beta > Gamma"

  @field-ranking @nf3-viewer
  Scenario: A required Ranking field blocks submit while unranked and submits once ranked
    When I create a form via GraphQL with the batch 3 fixture "ranking required"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    When I submit the new-fields form
    Then the new-fields form should be blocked by a validation error
    And the batch 3 form should show the validation message "Preference Order is required"
    When I move option "Beta" up on the viewer ranking field "nf3-ranking"
    And I submit the new-fields form
    Then the new-fields form should be submitted
    And the stored ranking of "nf3-ranking" should be "Beta > Alpha > Gamma"

  # ───────────────────── Responses table and Excel export ─────────────────────

  @field-address @field-ranking @nf3-responses
  Scenario: Submitted answers appear in Responses and in the Excel export - Address as one joined line, Ranking as "A > B > C"
    When I create a form via GraphQL with the batch 3 fixture "address and ranking"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    When I fill the viewer address field "nf3-address" part "line1" with "12 Anna Salai"
    And I fill the viewer address field "nf3-address" part "city" with "Chennai"
    And I fill the viewer address field "nf3-address" part "state" with "Tamil Nadu"
    And I fill the viewer address field "nf3-address" part "postalCode" with "600002"
    And I fill the viewer address field "nf3-address" part "country" with "India"
    And I leave the viewer address field "nf3-address"
    And I move option "Blue" up on the viewer ranking field "nf3-ranking"
    And I move option "Blue" up on the viewer ranking field "nf3-ranking"
    And I submit the new-fields form
    Then the new-fields form should be submitted
    And the stored address of "nf3-address" should be exactly:
      | line1      | 12 Anna Salai |
      | city       | Chennai       |
      | state      | Tamil Nadu    |
      | postalCode | 600002        |
      | country    | India         |
    And the stored ranking of "nf3-ranking" should be "Blue > Red > Green"
    When I navigate to the downstream form responses page
    Then the latest response row should show "12 Anna Salai, Chennai, Tamil Nadu, 600002, India" under "Home Address"
    And the latest response row should show "Blue > Red > Green" under "Preference Order"
    And the Excel export should have "12 Anna Salai, Chennai, Tamil Nadu, 600002, India" under "Home Address"
    And the Excel export should have "Blue > Red > Green" under "Preference Order"

  # ───────────────────────────── Responses filters ─────────────────────────────

  @field-address @nf3-filters
  Scenario Outline: Responses filter - Address contains "<value>" matches any part and leaves <rows> rows
    When I create a form via GraphQL with the batch 3 fixture "address and ranking"
    And I publish the form
    And I submit these batch 3 responses via GraphQL:
      | address                                              | ranking            |
      | line1=12 Anna Salai;city=Chennai;country=India       | Red > Green > Blue |
      | line1=4 Marine Drive;city=Mumbai;country=India       | Green > Red > Blue |
      | line1=9 Park Lane;city=Chennai;country=India         | Red > Blue > Green |
    And I navigate to the downstream form responses page
    Then the batch 3 responses table should have 3 rows
    When I open the filter modal
    And I add a filter for field "Home Address" with operator "contains" and value "<value>"
    And I apply the filters
    Then the batch 3 responses table should have <rows> rows

    Examples:
      | value        | rows |
      | Chennai      | 2    |
      | India        | 3    |
      | Marine Drive | 1    |

  @field-address @nf3-filters
  Scenario: Responses filter - Address does not contain removes the matching rows
    When I create a form via GraphQL with the batch 3 fixture "address and ranking"
    And I publish the form
    And I submit these batch 3 responses via GraphQL:
      | address                                              | ranking            |
      | line1=12 Anna Salai;city=Chennai;country=India       | Red > Green > Blue |
      | line1=4 Marine Drive;city=Mumbai;country=India       | Green > Red > Blue |
    And I navigate to the downstream form responses page
    Then the batch 3 responses table should have 2 rows
    When I open the filter modal
    And I add a filter for field "Home Address" with operator "does not contain" and value "Chennai"
    And I apply the filters
    Then the batch 3 responses table should have 1 rows
    And the batch 3 responses table should contain "Mumbai"
    And the batch 3 responses table should not contain "Chennai"

  @field-ranking @nf3-filters
  Scenario: Responses filter - Ranking "Ranked first is" keeps only the responses that put that option first
    When I create a form via GraphQL with the batch 3 fixture "address and ranking"
    And I publish the form
    And I submit these batch 3 responses via GraphQL:
      | address                                              | ranking            |
      | line1=12 Anna Salai;city=Chennai;country=India       | Red > Green > Blue |
      | line1=4 Marine Drive;city=Mumbai;country=India       | Green > Red > Blue |
      | line1=9 Park Lane;city=Chennai;country=India         | Red > Blue > Green |
    And I navigate to the downstream form responses page
    Then the batch 3 responses table should have 3 rows
    When I open the filter modal
    And I add a ranked-first filter for field "Preference Order" with option "Red"
    And I apply the filters
    Then the batch 3 responses table should have 2 rows
    And the batch 3 responses table should contain "Anna Salai"
    And the batch 3 responses table should contain "Park Lane"
    And the batch 3 responses table should not contain "Marine Drive"

  # ───────────────────────────── Conditional logic ─────────────────────────────

  @field-address @nf3-conditions
  Scenario: Address text shows and hides a dependent question (rules match the joined single line)
    When I create a form via GraphQL with the batch 3 fixture "address condition"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    And the viewer field "Chennai Follow-up" should be hidden
    When I fill the viewer address field "nf3-address" part "city" with "Chennai"
    Then the viewer field "Chennai Follow-up" should be visible
    When I fill the viewer address field "nf3-address" part "city" with "Mumbai"
    Then the viewer field "Chennai Follow-up" should be hidden
    When I fill the viewer address field "nf3-address" part "line1" with "Chennai Central Road"
    Then the viewer field "Chennai Follow-up" should be visible

  @field-ranking @nf3-conditions
  Scenario: The top-ranked option drives equals and not-equals rules
    When I create a form via GraphQL with the batch 3 fixture "ranking condition"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    And the viewer field "Red Fan Question" should be hidden
    When I keep the listed order on the viewer ranking field "nf3-ranking"
    Then the viewer field "Red Fan Question" should be visible
    And the viewer field "Not Red Question" should be hidden
    When I move option "Green" up on the viewer ranking field "nf3-ranking"
    Then the viewer ranking field "nf3-ranking" should list "Green > Red > Blue"
    And the viewer field "Red Fan Question" should be hidden
    And the viewer field "Not Red Question" should be visible

  # ───────────────────────────── Analytics ─────────────────────────────

  @field-ranking @nf3-responses
  Scenario: Ranking analytics lists the options by average rank
    When I create a form via GraphQL with the batch 3 fixture "address and ranking"
    And I publish the form
    And I submit these batch 3 responses via GraphQL:
      | address                                              | ranking            |
      | line1=12 Anna Salai;city=Chennai;country=India       | Red > Green > Blue |
      | line1=4 Marine Drive;city=Mumbai;country=India       | Red > Blue > Green |
      | line1=9 Park Lane;city=Chennai;country=India         | Green > Red > Blue |
    And I navigate to the form analytics page
    And I open the fields tab in analytics
    And I open the field analytics card for "Preference Order"
    Then the ranking average ranks should list in order:
      | option | average |
      | Red    | 1.33    |
      | Green  | 2.00    |
      | Blue   | 2.67    |

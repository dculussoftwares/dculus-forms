@new-fields-batch1
Feature: New field types, batch 1 — Website URL, Time and Yes/No

  Covers the builder (palette, settings, persistence, reorder, duplicate), the public
  viewer (widgets, validation, conditions, URL prefill) and the Responses surface
  (table, detail panel, Excel export) for the `url_field`, `time_field` and
  `yes_no_field` types.

  Notes for maintainers
  - Forms are created through GraphQL (unique title per run), so scenarios are
    independent and safe under `parallel: 6` against the shared Postgres.
  - Builder scenarios use the L1 layout and click the rail page, like @field-library.
  - Time pickers are driven through the widget's <select>s (see support/newFieldsBatch1Selectors.ts).
  - Requires the English locale.

  Background:
    Given I sign in with valid credentials

  # ───────────────────────────── Builder ─────────────────────────────

  @field-url @nf-builder
  Scenario: Website URL field - add from the palette, configure settings, settings persist after reload
    When I create a form via GraphQL with the new-fields fixture "blank builder"
    And I open the collaborative builder
    And I click the rail page "New Fields"
    And I add the new-fields palette field "url"
    And I open the settings of the newest field
    And I set the new-fields setting "label" to "Company Website E2E"
    And I set the new-fields setting "hint" to "Include the full address"
    And I set the new-fields setting "placeholder" to "https://your.company"
    And I turn on the required setting
    And I save the field settings
    And I reload the collaborative builder page
    Then the collaborative builder should load successfully
    When I click the JSON tab in the sidebar
    Then I should see the JSON schema preview
    And the persisted schema should contain a "url_field" field labelled "Company Website E2E" with:
      | hint                | Include the full address |
      | placeholder         | https://your.company     |
      | validation.required | true                     |

  @field-time @nf-builder
  Scenario: Time field - add from the palette, configure min, max and format, settings persist after reload
    When I create a form via GraphQL with the new-fields fixture "blank builder"
    And I open the collaborative builder
    And I click the rail page "New Fields"
    And I add the new-fields palette field "time"
    And I open the settings of the newest field
    And I set the new-fields setting "label" to "Opening Time E2E"
    And I set the Time field bound "min" to "09:00"
    And I set the Time field bound "max" to "17:30"
    And I choose the Time field display format "24h"
    And I turn on the required setting
    And I save the field settings
    And I reload the collaborative builder page
    Then the collaborative builder should load successfully
    When I click the JSON tab in the sidebar
    Then I should see the JSON schema preview
    And the persisted schema should contain a "time_field" field labelled "Opening Time E2E" with:
      | minTime             | 09:00 |
      | maxTime             | 17:30 |
      | timeFormat          | 24h   |
      | validation.required | true  |

  @field-yes-no @nf-builder
  Scenario: Yes-No field - add from the palette, set custom labels, settings persist after reload
    When I create a form via GraphQL with the new-fields fixture "blank builder"
    And I open the collaborative builder
    And I click the rail page "New Fields"
    And I add the new-fields palette field "yesNo"
    And I open the settings of the newest field
    And I set the new-fields setting "label" to "Terms Accepted E2E"
    And I set the new-fields setting "yesLabel" to "I accept"
    And I set the new-fields setting "noLabel" to "I decline"
    And I turn on the required setting
    And I save the field settings
    And I reload the collaborative builder page
    Then the collaborative builder should load successfully
    When I click the JSON tab in the sidebar
    Then I should see the JSON schema preview
    And the persisted schema should contain a "yes_no_field" field labelled "Terms Accepted E2E" with:
      | yesLabel            | I accept  |
      | noLabel             | I decline |
      | validation.required | true      |

  @field-yes-no @field-time @nf-builder
  Scenario: Yes-No custom labels and Time min-max survive reordering and duplicating the fields
    When I create a form via GraphQL with the new-fields fixture "reorder"
    And I open the collaborative builder
    And I click the rail page "New Fields"
    Then the builder card for "nf-yes-no" should show the labels "Agree" and "Decline"
    When I move the builder field "nf-yes-no" down
    And I duplicate the builder field "nf-yes-no"
    And I duplicate the builder field "nf-time"
    And I wait for the builder changes to sync
    And I click the JSON tab in the sidebar
    Then I should see the JSON schema preview
    And the persisted schema should list field "nf-time" before field "nf-yes-no"
    And the persisted schema should contain 2 "yes_no_field" fields all with:
      | yesLabel | Agree   |
      | noLabel  | Decline |
    And the persisted schema should contain 2 "time_field" fields all with:
      | minTime    | 09:00 |
      | maxTime    | 17:00 |
      | timeFormat | 24h   |

  # ───────────────────────────── URL field (viewer) ─────────────────────────────

  @field-url @nf-viewer
  Scenario Outline: URL field completes a missing scheme when the respondent leaves the box (<typed>)
    When I create a form via GraphQL with the new-fields fixture "url"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    When I type "<typed>" into the viewer url field "nf-url"
    And I leave the viewer url field "nf-url"
    Then the viewer url field "nf-url" should contain "<shown>"

    Examples:
      | typed                    | shown                    |
      | example.com/docs         | https://example.com/docs |
      | http://example.org/a?b=1 | http://example.org/a?b=1 |

  @field-url @nf-viewer
  Scenario Outline: URL field rejects an invalid address (<reason>)
    When I create a form via GraphQL with the new-fields fixture "url"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    When I type "<typed>" into the viewer url field "nf-url"
    And I leave the viewer url field "nf-url"
    And I submit the new-fields form
    Then the new-fields form should be blocked by a validation error

    Examples:
      | reason              | typed             |
      | javascript scheme   | javascript:alert1 |
      | whitespace in value | my site.com       |
      | host without a dot  | intranet          |
      | file scheme         | file:///etc/hosts |

  @field-url @nf-viewer
  Scenario: URL field rejects an address longer than 2048 characters
    When I create a form via GraphQL with the new-fields fixture "url"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    When I type an address of 2049 characters into the viewer url field "nf-url"
    And I leave the viewer url field "nf-url"
    And I submit the new-fields form
    Then the new-fields form should be blocked by a validation error

  # ───────────────────────────── Time field (viewer) ─────────────────────────────

  @field-time @nf-viewer
  Scenario Outline: Time field enforces its window - <time> in <min>-<max> is <result>
    When I create a form via GraphQL with a time field from "<min>" to "<max>" in "24h" format
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    When I set the viewer time field "nf-time" to "<time>"
    And I submit the new-fields form
    Then the new-fields form should be <result>

    Examples: plain window
      | min   | max   | time  | result    |
      | 09:00 | 17:00 | 08:59 | blocked   |
      | 09:00 | 17:00 | 17:00 | submitted |

    Examples: window that wraps midnight
      | min   | max   | time  | result    |
      | 22:00 | 02:00 | 23:30 | submitted |
      | 22:00 | 02:00 | 01:15 | submitted |
      | 22:00 | 02:00 | 12:00 | blocked   |

  @field-time @nf-viewer
  Scenario: Time field on a 12-hour clock shows AM-PM but stores 24-hour HH:mm
    When I create a form via GraphQL with the new-fields fixture "time 12-hour"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    When I set the viewer time field "nf-time" to "14:30"
    Then the viewer time field "nf-time" should read "14:30"
    And the viewer time field "nf-time" should show the AM-PM control set to "PM"
    When I submit the new-fields form
    Then the new-fields form should be submitted
    And the stored response value of "nf-time" should be "14:30"

  # ───────────────────────────── Yes/No field (viewer) ─────────────────────────────

  @field-yes-no @nf-viewer
  Scenario: Yes-No field shows custom labels but stores the canonical answer
    When I create a form via GraphQL with the new-fields fixture "yes-no custom labels"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    And the viewer yes-no field "nf-yes-no" should offer "Agree" and "Decline"
    When I choose "Decline" on the viewer yes-no field "nf-yes-no"
    Then the viewer yes-no field "nf-yes-no" should have "Decline" selected
    When I submit the new-fields form
    Then the new-fields form should be submitted
    And the stored response value of "nf-yes-no" should be "no"

  # ───────────────────── Responses table, detail panel and export ─────────────────────

  @field-url @field-time @field-yes-no @nf-responses
  Scenario: Submitted answers appear in Responses - Yes/No as its custom label, Time as HH:mm, URL as a link - and in the Excel export
    When I create a form via GraphQL with the new-fields fixture "all three"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    When I type "example.com/docs" into the viewer url field "nf-url"
    And I leave the viewer url field "nf-url"
    And I set the viewer time field "nf-time" to "14:30"
    And I choose "Agree" on the viewer yes-no field "nf-yes-no"
    And I submit the new-fields form
    Then the new-fields form should be submitted
    And the stored response value of "nf-url" should be "https://example.com/docs"
    And the stored response value of "nf-time" should be "14:30"
    And the stored response value of "nf-yes-no" should be "yes"
    When I navigate to the downstream form responses page
    Then the latest response row should show "https://example.com/docs" under "Website"
    And the latest response row should show "14:30" under "Pickup Time"
    And the latest response row should show "Agree" under "Consent"
    When I open the latest response detail panel
    Then the response detail panel should link to "https://example.com/docs"
    When I close the response detail panel
    Then the Excel export should have "14:30" under "Pickup Time"
    And the Excel export should have "Agree" under "Consent"
    And the Excel export should have "https://example.com/docs" under "Website"

  # ───────────────────────────── Conditional logic ─────────────────────────────

  @field-yes-no @nf-conditions
  Scenario: Yes-No answer shows and hides a dependent question
    When I create a form via GraphQL with the new-fields fixture "yes-no condition"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    And the viewer field "Tell us why" should be hidden
    When I choose "Yes" on the viewer yes-no field "nf-yes-no"
    Then the viewer field "Tell us why" should be visible
    When I choose "No" on the viewer yes-no field "nf-yes-no"
    Then the viewer field "Tell us why" should be hidden

  @field-time @nf-conditions
  Scenario: Time answer drives before and after rules
    When I create a form via GraphQL with the new-fields fixture "time condition"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    And the viewer field "Morning Follow-up" should be hidden
    And the viewer field "Afternoon Follow-up" should be hidden
    When I set the viewer time field "nf-time" to "09:30"
    Then the viewer field "Morning Follow-up" should be visible
    And the viewer field "Afternoon Follow-up" should be hidden
    When I set the viewer time field "nf-time" to "15:00"
    Then the viewer field "Afternoon Follow-up" should be visible
    And the viewer field "Morning Follow-up" should be hidden

  @field-url @nf-conditions
  Scenario: Filling and clearing the URL field shows and hides a dependent question
    When I create a form via GraphQL with the new-fields fixture "url condition"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    And the viewer field "Website Follow-up" should be hidden
    When I type "example.com" into the viewer url field "nf-url"
    And I leave the viewer url field "nf-url"
    Then the viewer field "Website Follow-up" should be visible
    When I clear the viewer url field "nf-url"
    Then the viewer field "Website Follow-up" should be hidden

  # ───────────────────────────── URL prefill ─────────────────────────────

  @field-url @field-time @field-yes-no @nf-prefill
  Scenario: A link fills the URL, Time and Yes-No answers (?fieldId=value)
    When I create a form via GraphQL with the new-fields fixture "all three"
    And I publish the form
    And I get the form short URL
    And I open the form viewer with the prefill query "nf-url=example.com%2Fprefilled&nf-time=14:30&nf-yes-no=yes"
    Then I should see the form in the viewer
    And the viewer url field "nf-url" should contain "https://example.com/prefilled"
    And the viewer time field "nf-time" should read "14:30"
    And the viewer yes-no field "nf-yes-no" should have "Agree" selected

  @field-url @field-time @field-yes-no @nf-prefill
  Scenario: Prefill values that do not fit the field are dropped
    When I create a form via GraphQL with the new-fields fixture "all three"
    And I publish the form
    And I get the form short URL
    And I open the form viewer with the prefill query "nf-url=javascript%3Aalert(1)&nf-time=25:99&nf-yes-no=maybe"
    Then I should see the form in the viewer
    And the viewer url field "nf-url" should contain ""
    And the viewer time field "nf-time" should read ""
    And the viewer yes-no field "nf-yes-no" should have nothing selected

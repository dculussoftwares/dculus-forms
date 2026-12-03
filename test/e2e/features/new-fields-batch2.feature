@new-fields-batch2
Feature: New field types, batch 2 — Slider and Image choice

  Covers the builder (palette, settings, image upload, persistence, reorder, duplicate), the public
  viewer (keyboard, selection, validation, conditions, URL prefill) and the Responses surface
  (table, Excel export) for the `slider_field` and `image_choice_field` types.

  Notes for maintainers
  - Forms are created through GraphQL (unique title per run), so scenarios are
    independent and safe under `parallel: 6` against the shared Postgres.
  - Builder scenarios use the L1 layout and click the rail page, like @field-library and @new-fields-batch1.
  - The slider is a native range input: it is driven with the keyboard (Home / End / arrows), never by
    pixel dragging. Untouched sliders show "No answer" and store nothing.
  - Image choice answers are always a list of option labels; the "stored response value" step
    therefore sees a comma-joined string ("Red,Blue").
  - Fixture options either have no picture (placeholder tile) or point at an address that never loads
    (the tile falls back to the placeholder), so viewer scenarios do not depend on any CDN.
  - @nf2-upload needs the backend's R2 / S3 upload credentials (FormOptionImage goes to the public bucket).
  - Requires the English locale.

  Background:
    Given I sign in with valid credentials

  # ───────────────────────────── Builder: Slider ─────────────────────────────

  @field-slider @nf2-builder
  Scenario: Slider field - add from the palette, configure range, step, labels and default, settings persist after reload
    When I create a form via GraphQL with the batch 2 fixture "blank builder"
    And I open the collaborative builder
    And I click the rail page "New Fields 2"
    And I add the batch 2 palette field "slider"
    And I open the settings of the newest field
    And I set the new-fields setting "label" to "Pain Level E2E"
    And I set the slider setting "min" to "10"
    And I set the slider setting "max" to "50"
    And I set the slider setting "step" to "5"
    And I set the slider setting "default" to "30"
    And I set the slider setting "lowLabel" to "Mild"
    And I set the slider setting "highLabel" to "Severe"
    And I turn the slider show-value setting "off"
    And I turn on the required setting
    And I save the field settings
    And I reload the collaborative builder page
    Then the collaborative builder should load successfully
    When I click the JSON tab in the sidebar
    Then I should see the JSON schema preview
    And the persisted schema should contain a "slider_field" field labelled "Pain Level E2E" with:
      | minValue            | 10     |
      | maxValue            | 50     |
      | step                | 5      |
      | defaultValue        | 30     |
      | lowLabel            | Mild   |
      | highLabel           | Severe |
      | showValue           | false  |
      | validation.required | true   |

  # ───────────────────────────── Builder: Image choice ─────────────────────────────

  @field-image-choice @nf2-builder
  Scenario: Image choice field - add from the palette, edit options, add an option, switch to multiple, settings persist after reload
    When I create a form via GraphQL with the batch 2 fixture "blank builder"
    And I open the collaborative builder
    And I click the rail page "New Fields 2"
    And I add the batch 2 palette field "imageChoice"
    And I open the settings of the newest field
    And I set the new-fields setting "label" to "Pick a Pet E2E"
    And I set the image choice option 0 label to "Cat"
    And I set the image choice option 1 label to "Dog"
    And I add an image choice option
    And I set the image choice option 2 label to "Bird"
    And I turn the image choice multiple setting "on"
    And I turn on the required setting
    And I save the field settings
    And I reload the collaborative builder page
    Then the collaborative builder should load successfully
    When I click the JSON tab in the sidebar
    Then I should see the JSON schema preview
    And the persisted schema should contain a "image_choice_field" field labelled "Pick a Pet E2E" with:
      | options.0           | Cat  |
      | options.1           | Dog  |
      | options.2           | Bird |
      | optionImages.0      |      |
      | optionImages.2      |      |
      | multiple            | true |
      | validation.required | true |

  # Needs a real S3/R2 bucket for POST /upload; the CI runner has none (PUBLIC_S3_ENDPOINT points at an unused localhost:9000), so it is excluded from CI.
  @field-image-choice @nf2-builder @nf2-upload @skip-ci
  Scenario: Image choice field - upload a picture for an option in settings and it persists after reload
    When I create a form via GraphQL with the batch 2 fixture "blank builder"
    And I open the collaborative builder
    And I click the rail page "New Fields 2"
    And I add the batch 2 palette field "imageChoice"
    And I open the settings of the newest field
    And I set the new-fields setting "label" to "Upload Pet E2E"
    And I set the image choice option 0 label to "Cat"
    And I upload the fixture image to image choice option 0
    Then image choice option 0 should show an uploaded image
    When I save the field settings
    And I reload the collaborative builder page
    Then the collaborative builder should load successfully
    When I click the JSON tab in the sidebar
    Then I should see the JSON schema preview
    And the persisted schema should have an https image url for option 0 of the "image_choice_field" field labelled "Upload Pet E2E"

  @field-image-choice @nf2-builder
  Scenario: Image choice field - removing an option picture clears it but keeps the option
    When I create a form via GraphQL with the batch 2 fixture "reorder"
    And I open the collaborative builder
    And I click the rail page "New Fields 2"
    And I open the settings of the builder field "nf2-image-choice"
    Then image choice option 0 should show an uploaded image
    When I remove the image of image choice option 0
    And I save the field settings
    And I reload the collaborative builder page
    Then the collaborative builder should load successfully
    When I click the JSON tab in the sidebar
    Then I should see the JSON schema preview
    And the persisted schema should contain a "image_choice_field" field labelled "Favourite Colour" with:
      | options.0      | Red  |
      | optionImages.0 |      |
      | optionImages.2 | https://cdn.example.com/e2e/option-image.png |

  @field-slider @field-image-choice @nf2-builder
  Scenario: Slider range and Image choice options with pictures survive reordering and duplicating the fields
    When I create a form via GraphQL with the batch 2 fixture "reorder"
    And I open the collaborative builder
    And I click the rail page "New Fields 2"
    And I move the builder field "nf2-slider" down
    And I duplicate the builder field "nf2-slider"
    And I duplicate the builder field "nf2-image-choice"
    And I wait for the builder changes to sync
    And I click the JSON tab in the sidebar
    Then I should see the JSON schema preview
    And the persisted schema should list field "nf2-image-choice" before field "nf2-slider"
    And the persisted schema should contain 2 "slider_field" fields all with:
      | minValue     | 10   |
      | maxValue     | 50   |
      | step         | 5    |
      | defaultValue | 30   |
      | lowLabel     | Poor |
      | highLabel    | Great |
    And the persisted schema should contain 2 "image_choice_field" fields all with:
      | options.0      | Red   |
      | options.1      | Green |
      | options.2      | Blue  |
      | optionImages.0 | https://cdn.example.com/e2e/option-image.png |
      | optionImages.1 |       |
      | optionImages.2 | https://cdn.example.com/e2e/option-image.png |
      | multiple       | true  |

  # ───────────────────────────── Slider (viewer) ─────────────────────────────

  @field-slider @nf2-viewer
  Scenario Outline: Slider keyboard interaction lands on the stepped value (<keys> gives <shown>)
    When I create a form via GraphQL with the batch 2 fixture "slider bounds"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    And the viewer slider "nf2-slider" should span 10 to 50 in steps of 5
    And the viewer slider "nf2-slider" should be unanswered
    When I press the keys "<keys>" on the viewer slider "nf2-slider"
    Then the viewer slider "nf2-slider" should read "<shown>"
    When I submit the new-fields form
    Then the new-fields form should be submitted
    And the stored response value of "nf2-slider" should be "<shown>"

    Examples:
      | keys                              | shown |
      | Home                              | 10    |
      | End                               | 50    |
      | Home,ArrowRight                   | 15    |
      | Home,ArrowRight,ArrowRight,ArrowRight | 25 |
      | End,ArrowLeft                     | 45    |

  @field-slider @nf2-viewer
  Scenario: Slider shows end labels and can be cleared back to no answer when optional
    When I create a form via GraphQL with the batch 2 fixture "slider decorated"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    And the viewer slider "nf2-slider" should label its ends "Poor" and "Great"
    And the viewer slider "nf2-slider" should not offer Clear
    When I press the keys "End" on the viewer slider "nf2-slider"
    Then the viewer slider "nf2-slider" should read "10"
    And the viewer slider "nf2-slider" should offer Clear
    When I click Clear on the viewer slider "nf2-slider"
    Then the viewer slider "nf2-slider" should be unanswered

  @field-slider @nf2-viewer
  Scenario: Slider can hide its value readout
    When I create a form via GraphQL with the batch 2 fixture "slider hidden value"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    And the viewer should not show a slider value readout

  @field-slider @nf2-viewer
  Scenario: An untouched optional slider submits with no value
    When I create a form via GraphQL with the batch 2 fixture "slider default"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    And the viewer slider "nf2-slider" should be unanswered
    When I submit the new-fields form
    Then the new-fields form should be submitted
    And the stored response value of "nf2-slider" should be ""

  @field-slider @nf2-viewer
  Scenario: A required slider blocks submit until it is moved and offers no Clear
    When I create a form via GraphQL with the batch 2 fixture "slider required"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    When I submit the new-fields form
    Then the new-fields form should be blocked by a validation error
    When I press the keys "Home,ArrowRight,ArrowRight" on the viewer slider "nf2-slider"
    Then the viewer slider "nf2-slider" should read "20"
    And the viewer slider "nf2-slider" should not offer Clear
    When I submit the new-fields form
    Then the new-fields form should be submitted
    And the stored response value of "nf2-slider" should be "20"

  # ───────────────────────────── Image choice (viewer) ─────────────────────────────

  @field-image-choice @nf2-viewer
  Scenario: Single-pick image choice behaves like a radio group and stores a one-item list
    When I create a form via GraphQL with the batch 2 fixture "image choice single"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    And the viewer image choice "nf2-image-choice" should be a "radiogroup" offering "Red,Green,Blue"
    And the viewer image choice "nf2-image-choice" should have selected ""
    When I choose "Red" on the viewer image choice "nf2-image-choice"
    And I choose "Blue" on the viewer image choice "nf2-image-choice"
    Then the viewer image choice "nf2-image-choice" should have selected "Blue"
    When I submit the new-fields form
    Then the new-fields form should be submitted
    And the stored response value of "nf2-image-choice" should be "Blue"

  @field-image-choice @nf2-viewer
  Scenario: Single-pick image choice moves its selection with the arrow keys and clears with Backspace when optional
    When I create a form via GraphQL with the batch 2 fixture "image choice single"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    When I choose "Red" on the viewer image choice "nf2-image-choice"
    And I press the key "ArrowRight" in the viewer
    Then the viewer image choice "nf2-image-choice" should have selected "Green"
    When I press the key "Backspace" in the viewer
    Then the viewer image choice "nf2-image-choice" should have selected ""

  @field-image-choice @nf2-viewer
  Scenario: Multiple-pick image choice allows several tiles, toggles them off and stores them in option order
    When I create a form via GraphQL with the batch 2 fixture "image choice multiple"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    And the viewer image choice "nf2-image-choice" should be a "group" offering "Red,Green,Blue"
    When I choose "Blue" on the viewer image choice "nf2-image-choice"
    And I choose "Red" on the viewer image choice "nf2-image-choice"
    And I choose "Green" on the viewer image choice "nf2-image-choice"
    And I choose "Green" on the viewer image choice "nf2-image-choice"
    Then the viewer image choice "nf2-image-choice" should have selected "Red,Blue"
    When I submit the new-fields form
    Then the new-fields form should be submitted
    And the stored response value of "nf2-image-choice" should be "Red,Blue"

  @field-image-choice @nf2-viewer
  Scenario: An option without a picture shows a placeholder and is still selectable
    When I create a form via GraphQL with the batch 2 fixture "image choice with images"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    And the viewer image choice "nf2-image-choice" option "Green" should show a placeholder
    When I choose "Green" on the viewer image choice "nf2-image-choice"
    Then the viewer image choice "nf2-image-choice" should have selected "Green"
    When I submit the new-fields form
    Then the new-fields form should be submitted
    And the stored response value of "nf2-image-choice" should be "Green"

  @field-image-choice @nf2-viewer
  Scenario: A required image choice blocks submit until a tile is picked and cannot be cleared by re-clicking
    When I create a form via GraphQL with the batch 2 fixture "image choice required"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    When I submit the new-fields form
    Then the new-fields form should be blocked by a validation error
    When I choose "Green" on the viewer image choice "nf2-image-choice"
    And I choose "Green" on the viewer image choice "nf2-image-choice"
    Then the viewer image choice "nf2-image-choice" should have selected "Green"
    When I submit the new-fields form
    Then the new-fields form should be submitted
    And the stored response value of "nf2-image-choice" should be "Green"

  # ───────────────────── Responses table, detail and export ─────────────────────

  @field-slider @field-image-choice @nf2-responses
  Scenario: Submitted answers appear in Responses - Slider as its number, Image choice as its labels - and in the Excel export
    When I create a form via GraphQL with the batch 2 fixture "both"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    When I press the keys "Home,ArrowRight,ArrowRight,ArrowRight,ArrowRight,ArrowRight,ArrowRight,ArrowRight" on the viewer slider "nf2-slider"
    And I choose "Red" on the viewer image choice "nf2-image-choice"
    And I choose "Blue" on the viewer image choice "nf2-image-choice"
    And I submit the new-fields form
    Then the new-fields form should be submitted
    And the stored response value of "nf2-slider" should be "70"
    And the stored response value of "nf2-image-choice" should be "Red,Blue"
    When I navigate to the downstream form responses page
    Then the latest response row should show "70" under "Satisfaction"
    And the latest response row should show "Red" under "Favourite Colour"
    And the latest response row should show "Blue" under "Favourite Colour"
    Then the Excel export should have "70" under "Satisfaction"
    And the Excel export should have a cell containing "Red" under "Favourite Colour"
    And the Excel export should have a cell containing "Blue" under "Favourite Colour"

  # ───────────────────────────── Conditional logic ─────────────────────────────

  @field-slider @nf2-conditions
  Scenario: Slider answer drives greater-than and less-than rules
    When I create a form via GraphQL with the batch 2 fixture "slider condition"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    And the viewer field "High Score Follow-up" should be hidden
    And the viewer field "Low Score Follow-up" should be hidden
    When I press the keys "Home,ArrowRight,ArrowRight,ArrowRight,ArrowRight,ArrowRight,ArrowRight,ArrowRight" on the viewer slider "nf2-slider"
    Then the viewer field "High Score Follow-up" should be visible
    And the viewer field "Low Score Follow-up" should be hidden
    When I press the keys "Home,ArrowRight,ArrowRight" on the viewer slider "nf2-slider"
    Then the viewer field "Low Score Follow-up" should be visible
    And the viewer field "High Score Follow-up" should be hidden
    When I click Clear on the viewer slider "nf2-slider"
    Then the viewer field "Low Score Follow-up" should be hidden
    And the viewer field "High Score Follow-up" should be hidden

  @field-image-choice @nf2-conditions
  Scenario: Picking and unpicking an image choice option shows and hides a dependent question
    When I create a form via GraphQL with the batch 2 fixture "image choice condition"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    And the viewer field "Why Red Follow-up" should be hidden
    When I choose "Blue" on the viewer image choice "nf2-image-choice"
    Then the viewer field "Why Red Follow-up" should be hidden
    When I choose "Red" on the viewer image choice "nf2-image-choice"
    Then the viewer field "Why Red Follow-up" should be visible
    When I choose "Red" on the viewer image choice "nf2-image-choice"
    Then the viewer field "Why Red Follow-up" should be hidden

  # ───────────────────────────── URL prefill ─────────────────────────────

  @field-slider @field-image-choice @nf2-prefill
  Scenario: A link fills the Slider and Image choice answers (?fieldId=value)
    When I create a form via GraphQL with the batch 2 fixture "both"
    And I publish the form
    And I get the form short URL
    And I open the form viewer with the prefill query "nf2-slider=70&nf2-image-choice=Red,Blue"
    Then I should see the form in the viewer
    And the viewer slider "nf2-slider" should read "70"
    And the viewer image choice "nf2-image-choice" should have selected "Red,Blue"

  @field-slider @field-image-choice @nf2-prefill
  Scenario: Prefill values that do not fit the field are dropped
    When I create a form via GraphQL with the batch 2 fixture "both"
    And I publish the form
    And I get the form short URL
    And I open the form viewer with the prefill query "nf2-slider=73&nf2-image-choice=Purple"
    Then I should see the form in the viewer
    And the viewer slider "nf2-slider" should be unanswered
    And the viewer image choice "nf2-image-choice" should have selected ""

  @field-image-choice @nf2-prefill
  Scenario: A link with several options only fills one on a single-pick Image choice
    When I create a form via GraphQL with the batch 2 fixture "image choice single"
    And I publish the form
    And I get the form short URL
    And I open the form viewer with the prefill query "nf2-image-choice=Green,Blue"
    Then I should see the form in the viewer
    And the viewer image choice "nf2-image-choice" should have selected "Green"

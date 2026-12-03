@new-fields-batch4
Feature: New field types, batch 4 — Signature and Matrix

  Covers the builder (palette, settings, persistence, reorder, duplicate), the public viewer
  (draw / typed signature pad, matrix grid, validation, keyboard, compact layout), the Responses
  surface (table, Excel export, MATRIX_IS filters), conditional logic and per-row analytics for the
  `signature_field` and `matrix_field` types.

  Notes for maintainers
  - Forms are created through GraphQL (unique title per run), so scenarios are independent and
    safe under `parallel: 6` against the shared Postgres. Conditions are seeded in the fixture;
    the builder condition pickers (condition-term-matrix-row-<i> / -column-<i>) are not driven here.
  - Builder scenarios use the L1 layout and click the rail page, like @nf-builder.
  - Scenarios tagged @nf4-upload submit a signature, which uploads a PNG to the private R2 bucket
    through the FormResponse flow. They are also tagged @skip-ci, which `pnpm test:e2e` excludes
    (CI's S3 endpoint is an unreachable localhost:9000). Run them where a bucket is configured:
    `--tags "@new-fields-batch4 and @nf4-upload"`.
  - Reuses steps from new-fields-batch1 (palette/settings/reorder/JSON assertions, submit, Excel
    export) and the @filter / downstream-responses steps.
  - Requires the English locale.

  Background:
    Given I sign in with valid credentials

  # ───────────────────────────── Builder ─────────────────────────────

  @field-signature @nf4-builder
  Scenario: Signature field - add from the palette, turn off the typed-name option, settings persist after reload
    When I create a form via GraphQL with the batch 4 fixture "blank builder"
    And I open the collaborative builder
    And I click the rail page "Signature and Matrix"
    And I add the batch 4 palette field "signature"
    And I open the settings of the newest field
    And I set the new-fields setting "label" to "Agreement Signature E2E"
    And I turn on the required setting
    And I turn off the signature typed-name setting
    And I save the field settings
    And I reload the collaborative builder page
    Then the collaborative builder should load successfully
    When I click the JSON tab in the sidebar
    Then I should see the JSON schema preview
    And the persisted schema should contain a "signature_field" field labelled "Agreement Signature E2E" with:
      | allowTyped          | false |
      | validation.required | true  |

  @field-matrix @nf4-builder
  Scenario: Matrix field - add from the palette, edit rows and columns, settings persist after reload
    When I create a form via GraphQL with the batch 4 fixture "blank builder"
    And I open the collaborative builder
    And I click the rail page "Signature and Matrix"
    And I add the batch 4 palette field "matrix"
    And I open the settings of the newest field
    Then the matrix settings should list 3 rows and 5 columns
    When I set the new-fields setting "label" to "Cafe Feedback E2E"
    And I set matrix row 1 to "Food quality"
    And I add a matrix row
    And I set matrix row 4 to "Cleanliness"
    And I remove matrix row 3
    And I remove matrix column 5
    And I remove matrix column 4
    And I turn on the required setting
    And I turn off the matrix require-all-rows setting
    And I save the field settings
    And I reload the collaborative builder page
    Then the collaborative builder should load successfully
    When I click the JSON tab in the sidebar
    Then I should see the JSON schema preview
    And the persisted schema should contain a "matrix_field" field labelled "Cafe Feedback E2E" with:
      | requireAllRows      | false |
      | validation.required | true  |
    And the persisted matrix field "Cafe Feedback E2E" should have rows "Food quality, Statement 2, Cleanliness" and columns "Strongly disagree, Disagree, Neutral"

  @field-matrix @field-signature @nf4-builder
  Scenario: Matrix rows and columns and the Signature typed-name setting survive reordering and duplicating the fields
    When I create a form via GraphQL with the batch 4 fixture "builder with both"
    And I open the collaborative builder
    And I click the rail page "Signature and Matrix"
    And I move the builder field "nf4-matrix" down
    And I duplicate the builder field "nf4-matrix"
    And I duplicate the builder field "nf4-signature"
    And I wait for the builder changes to sync
    And I click the JSON tab in the sidebar
    Then I should see the JSON schema preview
    And the persisted schema should list field "nf4-signature" before field "nf4-matrix"
    And the persisted schema should contain 2 "matrix_field" fields all keeping rows "Service quality, Value for money, Delivery speed" and columns "Poor, Fair, Excellent"
    And the persisted schema should contain 2 "signature_field" fields all with:
      | allowTyped | false |

  @field-matrix @nf4-builder @nf4-responses
  Scenario: Renaming a matrix row keeps the stored answers mapped to that row
    When I create a form via GraphQL with the batch 4 fixture "matrix rename"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    When I pick "Excellent" for row "Service quality" on the viewer matrix
    And I pick "Fair" for row "Value for money" on the viewer matrix
    And I pick "Poor" for row "Delivery speed" on the viewer matrix
    And I submit the new-fields form
    Then the new-fields form should be submitted
    And the stored matrix answer of "nf4-matrix" should map "r-service" to "c-excellent"
    # A published form hides the dashboard's Edit button, so enter the builder via the quick action
    When I navigate to the form builder
    And I click the rail page "Signature and Matrix"
    And I open the settings of the builder field "nf4-matrix"
    And I set matrix row 1 to "Support quality"
    And I save the field settings
    And I navigate to the downstream form responses page
    Then the latest response row should show "Support quality: Excellent" under "Satisfaction"
    And the latest response row should show "Value for money: Fair" under "Satisfaction"
    And the stored matrix answer of "nf4-matrix" should map "r-service" to "c-excellent"

  # ───────────────────────────── Signature (viewer) ─────────────────────────────

  @field-signature @nf4-viewer
  Scenario: Signature pad - draw with the mouse, undo stroke by stroke, then clear
    When I create a form via GraphQL with the batch 4 fixture "signature optional"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    And the viewer signature pad should be blank
    When I draw 2 strokes on the viewer signature pad
    Then the viewer signature pad should have ink
    When I undo the last viewer signature stroke
    Then the viewer signature pad should have ink
    When I undo the last viewer signature stroke
    Then the viewer signature pad should be blank
    When I draw 1 stroke on the viewer signature pad
    Then the viewer signature pad should have ink
    When I clear the viewer signature pad
    Then the viewer signature pad should be blank

  @field-signature @nf4-viewer
  Scenario: Signature pad offers a typed-name alternative that keeps its own input
    When I create a form via GraphQL with the batch 4 fixture "signature optional"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    When I switch the viewer signature pad to the "Type" tab
    And I type "Jordan Lee" as the viewer signature name
    Then the viewer signature name input should contain "Jordan Lee"
    When I switch the viewer signature pad to the "Draw" tab
    And I switch the viewer signature pad to the "Type" tab
    Then the viewer signature name input should contain "Jordan Lee"
    When I clear the viewer signature pad
    Then the viewer signature name input should contain ""

  @field-signature @nf4-viewer
  Scenario: Signature field with the typed-name option turned off only offers drawing
    When I create a form via GraphQL with the batch 4 fixture "signature draw only"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    And the viewer signature pad should not offer the typed-name option
    When I draw 1 stroke on the viewer signature pad
    Then the viewer signature pad should have ink

  @field-signature @nf4-viewer
  Scenario: A required Signature field blocks submit until it is signed
    When I create a form via GraphQL with the batch 4 fixture "signature required"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    When I submit the new-fields form
    Then the new-fields form should be blocked by a validation error

  @field-signature @nf4-viewer
  Scenario: A link cannot prefill a Signature answer
    When I create a form via GraphQL with the batch 4 fixture "signature optional"
    And I publish the form
    And I get the form short URL
    And I open the form viewer with the prefill query "nf4-signature=forged-signature.png"
    Then I should see the form in the viewer
    And the viewer signature pad should be blank
    And the viewer should not show a signature on file

  @field-signature @nf4-viewer @nf4-upload @skip-ci
  Scenario: Submitting a drawn signature stores a PNG storage key
    When I create a form via GraphQL with the batch 4 fixture "signature required"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    When I draw 2 strokes on the viewer signature pad
    And I submit the new-fields form
    Then the new-fields form should be submitted
    And the stored signature answer of "nf4-signature" should be one PNG storage key

  @field-signature @nf4-viewer @nf4-upload @skip-ci
  Scenario: Submitting a typed-name signature stores a PNG storage key
    When I create a form via GraphQL with the batch 4 fixture "signature required"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    When I switch the viewer signature pad to the "Type" tab
    And I type "Jordan Lee" as the viewer signature name
    And I submit the new-fields form
    Then the new-fields form should be submitted
    And the stored signature answer of "nf4-signature" should be one PNG storage key

  # ───────────────────────────── Matrix (viewer) ─────────────────────────────

  @field-matrix @nf4-viewer
  Scenario: Matrix field - pick one choice per row, change it, and clear the answers
    When I create a form via GraphQL with the batch 4 fixture "matrix optional"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    And the viewer matrix should render as a table
    And the viewer matrix row "Service quality" should have nothing selected
    When I pick "Excellent" for row "Service quality" on the viewer matrix
    And I pick "Fair" for row "Value for money" on the viewer matrix
    Then the viewer matrix row "Service quality" should have "Excellent" selected
    And the viewer matrix row "Value for money" should have "Fair" selected
    And the viewer matrix row "Delivery speed" should have nothing selected
    When I pick "Poor" for row "Service quality" on the viewer matrix
    Then the viewer matrix row "Service quality" should have "Poor" selected
    When I clear the viewer matrix answers
    Then the viewer matrix row "Service quality" should have nothing selected
    And the viewer matrix row "Value for money" should have nothing selected

  @field-matrix @nf4-viewer
  Scenario: Matrix field keyboard navigation - arrow keys move within a row, Tab moves to the next row
    When I create a form via GraphQL with the batch 4 fixture "matrix optional"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    When I focus the "Poor" choice of viewer matrix row "Service quality"
    And I press the "ArrowRight" key in the viewer
    Then the viewer matrix row "Service quality" should have "Fair" selected
    When I press the "ArrowRight" key in the viewer
    Then the viewer matrix row "Service quality" should have "Excellent" selected
    When I press the "ArrowLeft" key in the viewer
    Then the viewer matrix row "Service quality" should have "Fair" selected
    When I press the "Tab" key in the viewer
    Then the focused viewer control should belong to matrix row "Value for money"
    And the viewer matrix row "Value for money" should have nothing selected

  @field-matrix @nf4-viewer
  Scenario: A required Matrix with require-all-rows blocks submit until every row is answered
    When I create a form via GraphQL with the batch 4 fixture "matrix required all rows"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    When I submit the new-fields form
    Then the new-fields form should be blocked by a validation error
    When I pick "Excellent" for row "Service quality" on the viewer matrix
    And I pick "Fair" for row "Value for money" on the viewer matrix
    And I submit the new-fields form
    Then the new-fields form should be blocked by a validation error
    When I pick "Poor" for row "Delivery speed" on the viewer matrix
    And I submit the new-fields form
    Then the new-fields form should be submitted
    And the stored matrix answer of "nf4-matrix" should map "r-service" to "c-excellent"
    And the stored matrix answer of "nf4-matrix" should map "r-value" to "c-fair"
    And the stored matrix answer of "nf4-matrix" should map "r-speed" to "c-poor"

  @field-matrix @nf4-viewer
  Scenario: A required Matrix without require-all-rows accepts a single answered row
    When I create a form via GraphQL with the batch 4 fixture "matrix required any row"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    When I submit the new-fields form
    Then the new-fields form should be blocked by a validation error
    When I pick "Fair" for row "Value for money" on the viewer matrix
    And I submit the new-fields form
    Then the new-fields form should be submitted
    And the stored matrix answer of "nf4-matrix" should map "r-value" to "c-fair"

  @field-matrix @nf4-viewer
  Scenario: Matrix field switches to a stacked layout on a phone-sized viewport without scrolling sideways
    When I create a form via GraphQL with the batch 4 fixture "matrix optional"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    When I resize the viewer to a phone-sized viewport
    Then the viewer matrix should render in the compact layout
    And the viewer page should not scroll sideways
    When I pick "Excellent" for row "Delivery speed" on the viewer matrix
    Then the viewer matrix row "Delivery speed" should have "Excellent" selected

  # ───────────────────────── Responses table, export and filters ─────────────────────────

  @field-matrix @nf4-responses
  Scenario: A Matrix answer appears in the Responses table as Row-Column pairs and in the Excel export as one column per row
    When I create a form via GraphQL with the batch 4 fixture "matrix optional"
    And I publish the form
    And I get the form short URL
    And I submit a matrix response with these answers:
      | row             | column    |
      | Service quality | Excellent |
      | Value for money | Fair      |
      | Delivery speed  | Poor      |
    And I navigate to the downstream form responses page
    Then the latest response row should show "Service quality: Excellent" under "Satisfaction"
    And the latest response row should show "Value for money: Fair" under "Satisfaction"
    And the latest response row should show "Delivery speed: Poor" under "Satisfaction"
    Then the Excel export should have "Excellent" under "Satisfaction - Service quality"
    And the Excel export should have "Fair" under "Satisfaction - Value for money"
    And the Excel export should have "Poor" under "Satisfaction - Delivery speed"

  @field-matrix @nf4-filters
  Scenario Outline: Responses filter on a Matrix cell - <operator> Service quality is Excellent matches <count> of 3 responses
    When I create a form via GraphQL with the batch 4 fixture "matrix optional"
    And I publish the form
    And I get the form short URL
    And I submit a matrix response with these answers:
      | row             | column    |
      | Service quality | Excellent |
      | Value for money | Fair      |
    And I submit a matrix response with these answers:
      | row             | column |
      | Service quality | Poor   |
      | Value for money | Fair   |
    And I submit a matrix response with these answers:
      | row             | column    |
      | Service quality | Excellent |
      | Delivery speed  | Poor      |
    And I navigate to the downstream form responses page
    Then I should see 3 responses in the table
    When I open the filter modal
    And I add a matrix filter on field "Satisfaction" with operator "<operator>" where row "Service quality" is "Excellent"
    And I apply the filters
    Then I should see <count> responses in the table

    Examples:
      | operator      | count |
      | MATRIX_IS     | 2     |
      | MATRIX_IS_NOT | 1     |

  # ───────────────────────────── Conditional logic ─────────────────────────────

  @field-matrix @nf4-conditions
  Scenario: Matrix cell rule shows and hides a dependent question
    When I create a form via GraphQL with the batch 4 fixture "matrix condition"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    And the viewer field "Praise Follow-up" should be hidden
    When I pick "Fair" for row "Service quality" on the viewer matrix
    Then the viewer field "Praise Follow-up" should be hidden
    When I pick "Excellent" for row "Value for money" on the viewer matrix
    Then the viewer field "Praise Follow-up" should be hidden
    When I pick "Excellent" for row "Service quality" on the viewer matrix
    Then the viewer field "Praise Follow-up" should be visible
    When I pick "Poor" for row "Service quality" on the viewer matrix
    Then the viewer field "Praise Follow-up" should be hidden

  @field-signature @nf4-conditions
  Scenario: Signing and clearing the Signature pad shows and hides a dependent question (isFilled)
    When I create a form via GraphQL with the batch 4 fixture "signature filled condition"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    And the viewer field "Signed Follow-up" should be hidden
    When I draw 1 stroke on the viewer signature pad
    Then the viewer field "Signed Follow-up" should be visible
    When I clear the viewer signature pad
    Then the viewer field "Signed Follow-up" should be hidden

  @field-signature @nf4-conditions
  Scenario: An unsigned Signature pad shows a reminder that disappears once signed (isEmpty)
    When I create a form via GraphQL with the batch 4 fixture "signature empty condition"
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then I should see the form in the viewer
    And the viewer field "Unsigned Reminder" should be visible
    When I draw 1 stroke on the viewer signature pad
    Then the viewer field "Unsigned Reminder" should be hidden
    When I clear the viewer signature pad
    Then the viewer field "Unsigned Reminder" should be visible

  # ───────────────────────────── Field analytics ─────────────────────────────

  @field-matrix @nf4-responses
  Scenario: Field analytics shows the answer distribution for each Matrix row
    When I create a form via GraphQL with the batch 4 fixture "matrix optional"
    And I publish the form
    And I get the form short URL
    And I submit a matrix response with these answers:
      | row             | column    |
      | Service quality | Excellent |
      | Value for money | Fair      |
    And I submit a matrix response with these answers:
      | row             | column    |
      | Service quality | Excellent |
      | Value for money | Poor      |
    And I submit a matrix response with these answers:
      | row             | column |
      | Service quality | Fair   |
      | Value for money | Fair   |
    And I open the field analytics for "nf4-matrix"
    Then the matrix analytics should be visible
    And the matrix analytics row "r-service" should show "Excellent" answered 2 times
    And the matrix analytics row "r-service" should show "Fair" answered 1 times
    And the matrix analytics row "r-value" should show "Fair" answered 2 times
    And the matrix analytics row "r-value" should show "Poor" answered 1 times

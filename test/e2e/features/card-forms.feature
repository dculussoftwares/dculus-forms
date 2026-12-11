@card-forms
Feature: Card-based forms: one question at a time
  As a form owner
  I want to present a form one question per screen
  So that respondents focus on a single question at a time

  # Forms are created through GraphQL with layout.pageMode 'cards' (the viewer
  # renders cards wherever such a form exists; only the builder toggle is behind
  # VITE_ENABLE_CARD_FORMS). The respondent is anonymous, so progress is kept as a
  # device draft in localStorage (see form-viewer-device-draft.feature).

  Background:
    Given I sign in with valid credentials

  @card-forms-fill
  Scenario: A respondent answers one question per card and the stored response holds every answer
    When I create a card-mode form via GraphQL with questions across two pages
    And I publish the form
    Then the form should be published
    When I get the form short URL
    And I navigate to the form viewer with the short URL
    Then the viewer should show the card for "card-name"
    And the viewer card progress should read "1 of 4"
    And the viewer card should show the section "About you"
    # Required error blocks OK
    When I click next in the viewer
    Then I should see a required field error in the viewer
    And the viewer should show the card for "card-name"
    # Enter advances from a single-line input
    When I type "Ada" into the viewer input "card-name" and press Enter
    Then the viewer should show the card for "card-nick"
    And the viewer card progress should read "2 of 4"
    # Two answers from the same page, given on different cards
    When I fill the viewer input "card-nick" with "Countess"
    And I click next in the viewer
    Then the viewer should show the card for "card-city"
    # Back keeps answers
    When I click the card previous arrow
    Then the viewer should show the card for "card-nick"
    And the viewer input "card-nick" should have value "Countess"
    When I click next in the viewer
    And I type "London" into the viewer input "card-city" and press Enter
    Then the viewer should show the card for "card-notes"
    # Ctrl/Cmd+Enter advances from a textarea; plain Enter adds a line
    When I fill the viewer textarea "card-notes" with "First line"
    And I press Enter in the viewer textarea "card-notes"
    Then the viewer should show the card for "card-notes"
    When I submit the conditional logic form in the viewer
    Then the viewer should show the thank you screen
    And the stored response value of "card-name" should be "Ada"
    And the stored response value of "card-nick" should be "Countess"
    And the stored response value of "card-city" should be "London"
    And the stored response should include values for "card-name, card-nick, card-city, card-notes"

  @card-forms-logic
  Scenario: An answer reveals a later question as the next card
    When I create a card-mode form via GraphQL with conditional logic
    And I publish the form
    Then the form should be published
    When I get the form short URL
    And I navigate to the form viewer with the short URL
    Then the viewer should show the card for "logic-show"
    And the viewer card progress should read "1 of 4"
    # Choice cards auto-advance after a click, so no Next press follows a radio choice
    When I choose viewer radio option "Yes" for "Show the bonus question?"
    Then the viewer should show the card for "logic-skip"
    And the viewer card progress should read "2 of 5"
    When I choose viewer radio option "No" for "Skip the middle section?"
    Then the viewer should show the card for "logic-bonus"
    When I fill the viewer input "logic-bonus" with "Surprise"
    And I click next in the viewer
    Then the viewer should show the card for "logic-middle"

  @card-forms-logic
  Scenario: Skip to page removes the skipped cards from the sequence
    When I create a card-mode form via GraphQL with conditional logic
    And I publish the form
    Then the form should be published
    When I get the form short URL
    And I navigate to the form viewer with the short URL
    Then the viewer should show the card for "logic-show"
    When I click next in the viewer
    Then the viewer should show the card for "logic-skip"
    When I choose viewer radio option "Yes" for "Skip the middle section?"
    Then the viewer should show the card for "logic-end"
    And the viewer card progress should read "3 of 3"
    When I fill the viewer input "logic-end" with "The end"
    And I submit the conditional logic form in the viewer
    Then the viewer should show the thank you screen
    And the stored response should include values for "logic-skip, logic-end"

  @card-forms-resume
  Scenario: A reload reopens the viewer on the card the respondent was on
    When I create a card-mode form via GraphQL with questions across two pages
    And I publish the form
    Then the form should be published
    When I get the form short URL
    And I navigate to the form viewer with the short URL
    Then the viewer should show the card for "card-name"
    When I fill the viewer input "card-name" with "Grace"
    And I click next in the viewer
    And I fill the viewer input "card-nick" with "Amazing"
    And I click next in the viewer
    Then the viewer should show the card for "card-city"
    And the device draft should hold "Amazing" for "card-nick"
    And the device draft should hold "Grace" for "card-name"
    When I reload the viewer page
    Then the viewer should show the restored draft notice
    And the viewer should show the card for "card-city"
    When I click the card previous arrow
    Then the viewer should show the card for "card-nick"
    And the viewer input "card-nick" should have value "Amazing"

  @card-forms-fullscreen
  Scenario: A card form fills the screen, even one saved with the old boxed option
    When I create a boxed card-mode form via GraphQL on the split layout
    And I publish the form
    Then the form should be published
    When I get the form short URL
    And I navigate to the form viewer with the short URL
    Then the card welcome screen should promise 4 questions
    When I start the card form
    Then the viewer should show the card for "card-name"
    And the viewer input "card-name" should be focused
    And the card form should fill the screen
    When I narrow the viewer to a phone screen
    Then the viewer should not scroll sideways

  @card-forms-builder
  Scenario: A title and choices edited on the builder card show in the live form
    When I create a card-mode form via GraphQL for inline editing
    And I publish the form
    Then the form should be published
    When I get the form short URL
    And I open the collaborative builder with card forms enabled
    And I retitle the question "inline-name" on the card canvas to "What should we call you?"
    And I go to the next builder card
    Then the builder card should show the question "inline-choice" with choices "Yes, No"
    When I rename choice 1 to "Absolutely" and add the choice "Maybe" on the card canvas
    And I navigate to the form viewer with the short URL
    Then the live card should be titled "What should we call you?" after reloading
    When I click next in the viewer
    Then the viewer should show the card for "inline-choice"
    And the live card should offer the choices "Absolutely, No, Maybe"

  @card-forms-builder @card-forms-flag-off
  Scenario: With card forms turned off, nothing offers the choice but card forms still render
    When card forms are turned off for this session
    And I create a blank form from the create screen
    And I open the builder of the current form
    Then the builder canvas should show pages
    And the builder should not offer the Card or Classic switch
    When I create a card-mode form via GraphQL with questions across two pages
    And I open the builder of the current form
    Then the builder canvas should show "Card 1 of 4"
    And the builder should not offer the Card or Classic switch

  @card-forms-builder
  Scenario: The Design drawer switches a published form between cards and classic pages
    When I create a classic form via GraphQL for the card style toggle
    And I publish the form
    Then the form should be published
    When I get the form short URL
    And I open the collaborative builder with card forms enabled
    And I click the rail Intro card
    And I click the canvas toolbar Design button
    Then the design drawer should be visible
    And the form style "classic" should be selected
    When I choose the form style "cards"
    Then the form style "cards" should be selected
    When I navigate to the form viewer with the short URL
    Then the viewer should render cards after reloading
    And the viewer card progress should read "1 of 2"
    When I choose the form style "classic"
    Then the form style "classic" should be selected
    And the viewer should render classic pages after reloading
    And I should be on viewer page 1 of 2

  @card-forms-builder
  Scenario: The toolbar switch turns the builder canvas into one card at a time and back
    When I create a classic form via GraphQL for the card style toggle
    And I open the collaborative builder with card forms enabled
    Then the builder canvas should show pages
    When I switch the builder style to "cards" from the toolbar
    Then the builder canvas should show "Card 1 of 2"
    And the builder card should show the question "toggle-a"
    When I go to the next builder card
    Then the builder canvas should show "Card 2 of 2"
    And the builder card should show the question "toggle-b" with choices "Red, Blue"
    When I switch the builder style to "multipage" from the toolbar
    Then the builder canvas should show pages
    # Both questions and their choices survived the round trip
    When I navigate to the form dashboard from the builder
    And I publish the form
    And I get the form short URL
    And I navigate to the form viewer with the short URL
    Then the viewer should render classic pages after reloading
    And I should be on viewer page 1 of 2
    And the viewer should show the text "Question A"
    When I click next in the viewer
    Then the viewer should show the text "Question B"
    And the live card should offer the choices "Red, Blue"

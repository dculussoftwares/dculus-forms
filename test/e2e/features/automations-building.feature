@automations
Feature: Building automations
  The Steps view, the canvas, the gallery and the list at /builder/automations.

  Background:
    Given I sign in with valid credentials
    And I have a form for automation building

  @B1
  Scenario: B1 Steps and canvas show the same automation, the choice is remembered and a split forces the canvas
    Given an automation with an email step and a webhook step
    When I open that automation
    Then the steps view lists "form.submitted, email, webhook"
    When I switch the automation to the canvas
    Then the canvas shows 4 cards
    And the canvas is still shown after reloading
    When I switch the automation to steps
    Then the steps view lists "form.submitted, email, webhook"
    When I add a "split" step after the webhook step
    Then the canvas is forced and steps cannot be chosen
    When I remove the split on the canvas
    Then steps can be chosen again
    And the steps view lists "form.submitted, email, webhook" once steps is chosen

  @B2
  Scenario: B2 Steps can be added, edited and removed in any position
    Given an automation with an email step and a webhook step
    When I open that automation
    And I add a "delay" step after the "form.submitted" step
    And I add a "only-if" step after the "email" step
    Then the steps view lists "form.submitted, delay, email, only-if, webhook"
    When I remove the "email" step
    And I remove the "delay" step
    Then the steps view lists "form.submitted, only-if, webhook"
    And the saved draft has the steps "trigger, condition, webhook, end"

  @B2
  Scenario: B2 Unapplied edits are never lost silently
    Given an automation with an email step and a webhook step
    When I open that automation
    And I type a new address into the webhook step without applying it
    Then switching step, view or leaving asks first and keeping keeps what I typed
    When I discard the typed address by switching to the canvas
    Then the webhook step still has its old address
    When I type a new address into the webhook step without applying it
    And I apply it from the question by going back to the list
    Then the saved draft has the new webhook address

  @B3
  Scenario: B3 Every gallery start creates the matching automation
    Then every gallery start creates its automation
      | start              | trigger         | steps                           |
      | email              | form.submitted  | trigger,email,end               |
      | google-sheets      | form.submitted  | trigger,google-sheets,end       |
      | microsoft-sheets   | form.submitted  | trigger,microsoft-sheets,end    |
      | webhook            | form.submitted  | trigger,webhook,end             |
      | follow-up-email    | form.submitted  | trigger,delay,email,end         |
      | weekly-digest      | schedule        | trigger,digest,condition,email,end |
      | empty-formSubmitted | form.submitted | trigger,end                     |
      | empty-responseEdited | response.edited | trigger,end                    |
      | empty-schedule     | schedule        | trigger,digest,end              |

  @B4
  Scenario: B4 The list shows sentences, filters, counts, the switch and failures, also in Tamil
    Given a live automation whose webhook always fails
    And a draft automation that sends an email
    When the form receives a response
    And I open the automations list of the form
    Then the list describes "When someone submits, send it to a webhook"
    And the list describes "When someone submits, email team@example.com"
    And the list filters count "all 2, on 1, paused 1, attention 0"
    And the failing automation is eventually flagged as needing attention
    When I filter the list to "attention"
    Then only the failing automation is listed
    When I filter the list to "all"
    And I switch the failing automation off in the list
    Then the list filters count "all 2, on 0, paused 2, attention 1"
    And the list is translated to Tamil

  @B5
  Scenario: B5 A viewer only reads
    Given a live automation with an email step and a webhook step
    And a colleague who may "VIEWER" the form
    When the colleague opens that automation
    Then the colleague cannot change anything

  @B5
  Scenario: B5 An editor drafts but cannot turn delivery on
    Given an automation with an email step and a webhook step
    And a colleague who may "EDITOR" the form
    When the colleague opens that automation
    And the colleague adds a wait step
    Then the colleague's draft is saved but turning on needs an owner

  @B5
  Scenario: B5 Two people editing at once get a conflict instead of overwriting
    Given an automation with an email step and a webhook step
    And a colleague who may "EDITOR" the form
    When the colleague opens that automation
    And I open that automation
    And I add a "delay" step after the "form.submitted" step
    And the automation changes are autosaved
    And the colleague adds a wait step
    Then the colleague is told about the conflict and my version is kept

  @B6
  Scenario: B6 Duplicating an automation and a form
    Given an automation with an email step and a webhook step
    When I duplicate it from the automations list
    Then there is a draft copy with the same steps
    And duplicating the form copies both automations as drafts

  @B7
  Scenario: B7 Everything fits a phone
    Given an automation with an email step and a webhook step
    When I use a phone sized screen
    And I open the automations list of the form
    Then the page fits the screen
    When I open the gallery
    Then the page fits the screen
    When I open that automation
    And I add a "delay" step after the "email" step
    Then the steps view lists "form.submitted, email, delay, webhook"
    And the page fits the screen

  @D1
  Scenario: D1 The builder says why eleven spreadsheet steps cannot be turned on
    Given an automation with 11 spreadsheet steps
    When I open that automation
    And I try to turn it on
    Then the builder says an automation can hold at most 10 spreadsheet steps

  @E3
  Scenario: E3 An old Integrations address opens the automations list
    When I follow an old Integrations link for the form
    Then I am on the automations list of the form

  @E4
  Scenario: E4 A server without Google or Microsoft keys hides spreadsheets
    Given the server has no Google or Microsoft keys
    Then spreadsheets are offered nowhere in the app

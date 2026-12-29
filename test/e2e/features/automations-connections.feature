@automations @fake-providers
Feature: Connected accounts and spreadsheets in the app
  Google is played by test/fake-providers.

  Background:
    Given I sign in with valid credentials
    And I have a form for automation building

  @A1 @B2
  Scenario: A1 Connecting from a step keeps what was typed, and turning on creates the file
    Given an automation with an unconnected spreadsheet step
    When I open the spreadsheet step
    And I connect a first Google account from the step
    And I type a file name and connect a second account without applying
    Then I am back on the step with the second account and the typed file name
    When I apply the spreadsheet step and turn the automation on
    Then the step links to a file with that name in the second account

  @A1
  Scenario: A1 Cancelling at Google says so and connects nothing
    Given an automation with an unconnected spreadsheet step
    When I open the spreadsheet step
    And I cancel at the Google consent screen
    Then the step says I cancelled

  @A2 @A3
  Scenario: A2 A colleague sees a private account locked, and can use it once shared
    Given a live automation writing to my own spreadsheet account
    And a colleague who may "EDITOR" the form
    When the colleague opens the spreadsheet step
    Then the colleague sees who connected the account but cannot change the step
    And the colleague can still choose another account for it
    When I share the account from the step
    Then the colleague can pick the shared account and cannot share it

  @A4 @A5
  Scenario: A5 Settings lists where an account is used and refuses to remove it until unused
    Given a live automation writing to my own spreadsheet account
    When I open the connected accounts settings
    And I share my account and stop sharing it again
    And I try to remove my account
    Then the settings list the automation that uses it and keep the account
    When the automation is deleted
    And I remove my account from the settings
    Then the account is gone from the settings

  @A6
  Scenario: A6 A revoked account is reconnected from the step and rows are added again
    Given a live automation writing to my own spreadsheet account
    When Google revokes my account's access
    And a response is submitted to the form
    Then the step offers to reconnect the account
    When I reconnect the account from the step
    Then the next response is added to the spreadsheet

  @D3
  Scenario: D3 Earlier responses are offered when an automation is turned on
    Given the form already has 3 responses
    And a draft automation writing to my own spreadsheet account
    When I open that automation
    And I turn the automation on
    Then 3 earlier responses are offered
    When I add the earlier responses
    Then the offer says it is counting the responses
    And every response is in the sheet once

  @E1
  Scenario: E1 The Responses page button creates, opens or lists spreadsheet automations
    Given the form already has 1 responses
    When I press the Google Sheets button on the Responses page
    Then a new spreadsheet automation opens in the builder
    Given the form has one live spreadsheet automation instead
    Then the Responses page button links to its file
    Given the form has a second spreadsheet automation
    Then the Responses page button lists both
    Given the form has one automation with two spreadsheet steps instead
    Then the Responses page button numbers both steps

  @B5
  Scenario: B5 An editor cannot retry a test run that uses a private account
    Given a live automation writing to my own spreadsheet account
    And a test run of it failed because the account was revoked
    And a colleague who may "EDITOR" the form
    When the colleague retries that test run
    Then the colleague is told the account is not shared with them

@GraphQL @Automations @AutomationFlows @Security
Feature: Boundaries around automations

  Background:
    Given an automation workspace with an owner and an editor

  @A8
  Scenario: A8 Another organization's account is never accepted
    Given another organization has connected an account
    Then saving, updating and publishing with that account are refused
    And duplicating a graph that names it drops it
    And a run of a graph that names it delivers nothing

  @A9
  Scenario: A9 No token in responses, graphs, runs, logs or the database in clear
    Given the owner's account delivers a live spreadsheet step
    And a first response reached the spreadsheet
    When the provider revokes the account's access
    And the next response fails after one attempt and asks to reconnect
    Then no token appears in any response, stored graph, run, step output, request URL or log
    And the stored credentials are encrypted

  @B5
  Scenario: B5 A viewer can only read
    Then a viewer sees what runs but cannot draft, publish, switch, duplicate or delete

  @B5
  Scenario: B5 An editor drafts, only an owner turns delivery on
    Then an editor can draft a spreadsheet step but not publish or switch it on
    And the owner cannot publish the editor's private account, but can after it is shared

  @B5
  Scenario: B5 Two people editing at once
    Then the second save from the same revision is a conflict and does not overwrite

  @B6
  Scenario: B6 Duplicating an automation or a form carries no secret or file
    Given a live automation with a spreadsheet step and a signed webhook
    Then duplicating the automation gives a draft without the file or secret
    And duplicating the form gives drafts without account, secret or file

  @E4
  Scenario: E4 Without Google or Microsoft keys the server starts and refuses to connect
    Then a backend without provider keys is healthy and offers no connection

  @B5
  Scenario: B5 Testing a spreadsheet step needs a form owner or an account the tester may use
    Given the owner's account delivers a live spreadsheet step
    Then an editor cannot test it while the account is private
    And the owner can test it
    And an editor can test it once the account is shared
    And an editor cannot retry a test run after sharing stops

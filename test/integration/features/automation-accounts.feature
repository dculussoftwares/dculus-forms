@GraphQL @Automations @AutomationFlows @Connections @Security
Feature: Connecting accounts and what happens to them
  Google and Microsoft are played by test/fake-providers; everything else is the real API.

  Background:
    Given an automation workspace with an owner and an editor

  @A1 @A9
  Scenario: A1 Connecting Google and Microsoft stores private accounts and hands the browser only an id
    Then connecting a Google and a Microsoft account adds two private accounts of mine
    And nothing the browser received holds a token

  @A1
  Scenario: A1 A cancelled, tampered or foreign sign-in stores nothing
    Then cancelling consent returns "access_denied" and stores nothing
    And a tampered connect link returns "expired"
    And a connect link opened by another signed-in person returns "session_mismatch"
    And a callback finished by another person or nobody returns "session_mismatch"
    And a callback in a browser that did not start the flow returns "invalid_state"
    And somebody removed from the organization meanwhile gets "not_a_member"

  @A2
  Scenario: A2 A teammate sees who connected a private account, edits around it, but cannot re-point it
    Given the editor's private account delivers a live spreadsheet step
    Then the owner does not see it in the picker
    And the owner sees who connected the account on the step but not its address
    And the owner can change another step and publish
    But the owner cannot move or rename the spreadsheet of that step
    And the owner can change it after choosing an account of their own

  @A3
  Scenario: A3 An organization owner can delete a member's unused private account
    Then the owner can delete an unused private account of the editor

  @A4
  Scenario: A4 Unsharing keeps running automations delivering but nobody new can pick it
    Given the editor's shared account delivers an automation the owner published
    When the editor stops sharing it
    Then a new response still reaches the spreadsheet
    And the owner cannot pick the account for another automation or step

  @A5
  Scenario: A5 An account used by a live automation cannot be removed, and can once unused
    Given the owner's account delivers a live spreadsheet step
    Then removing the account is refused and names the automation
    When the step is removed from the live automation
    Then the account can be removed

  @A6
  Scenario: A6 Revoked access fails once with a clear message and reconnecting repairs the same account
    Given the owner's account delivers a live spreadsheet step
    And a first response reached the spreadsheet
    When the provider revokes the account's access
    Then the next response fails after one attempt and asks to reconnect
    And the account needs reconnecting and the owner is emailed about the failure
    When the owner connects the same Google account again
    Then it is the same account and active
    And later responses reach the same spreadsheet

  @A6
  Scenario: A6 A token rejected while it still looks valid is renewed without anybody noticing
    Given the owner's account delivers a live spreadsheet step
    And a first response reached the spreadsheet
    When the provider rejects the current access token
    Then a new response still reaches the spreadsheet

  @A7
  Scenario: A7 The connector leaves the organization
    Given the editor's shared account delivers an automation the owner published
    When the editor leaves the organization
    Then a new response still reaches the spreadsheet
    And the owner is told the account needs replacing

  @A7
  Scenario: A7 The connector's user account is deleted
    Given the editor's shared account delivers an automation the owner published
    When the editor's user is deleted
    Then a new response still reaches the spreadsheet
    And the owner is told the account needs replacing

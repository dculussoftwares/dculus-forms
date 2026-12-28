@GraphQL @Automations @Connections @Security
Feature: Connected accounts for automations
  As a member of an organization
  I want my connected Google account to stay mine until I share it
  So that nobody else can deliver data with it

  Background:
    Given the database is clean
    And an organization owner "conn-owner@test.com" exists with password "StrongPass123!" and organization "Connections Org"
    And another user "conn-editor@test.com" exists with password "StrongPass123!" in the same organization
    And another user "conn-outsider@test.com" exists with password "StrongPass123!" in a different organization "Other Connections Org"
    And an active form template named "Connections Template" with 2 fields exists
    And I create a form from template "Connections Template" with title "Connections Form" and description "Form for account tests"
    And I share the form with user "conn-editor@test.com" with "EDITOR" permission using scope "SPECIFIC_MEMBERS"
    And I create an automation named "Sheet Flow" with trigger type "form.submitted" on the form
    And "conn-editor@test.com" has connected the Google account "editor@example.com"

  Scenario: A private account is visible only to the person who connected it
    When I switch to user "conn-editor@test.com"
    Then I should see 1 connected account
    When I switch back to the organization owner
    Then I should see 0 connected accounts
    When I switch to user "conn-outsider@test.com"
    And I try to list the connected accounts
    Then the operation should fail with error "NO_ACCESS"

  Scenario: Nobody can put another person's private account in a step
    Given I switch back to the organization owner
    When I try to save a draft with a spreadsheet step using the connected account
    Then the operation should fail with error "CONNECTION_NOT_ALLOWED"
    When I switch to user "conn-editor@test.com"
    And I save a draft with a spreadsheet step using the connected account
    Then the saved draft should hold the account but no token or file

  Scenario: An organization owner cannot share a member's private account
    Given I switch back to the organization owner
    When I try to share the connected account
    Then the operation should fail with error "CONNECTION_NOT_ALLOWED"
    And I should see 0 connected accounts

  Scenario: An organization owner can stop sharing but not share again
    Given I switch to user "conn-editor@test.com"
    And I share the connected account
    When I switch back to the organization owner
    And I stop sharing the connected account
    Then I should see 0 connected accounts
    When I try to share the connected account
    Then the operation should fail with error "CONNECTION_NOT_ALLOWED"

  Scenario: Sharing lets a colleague use the account but not its picker token
    Given I switch to user "conn-editor@test.com"
    And I share the connected account
    When I switch back to the organization owner
    Then I should see 1 connected account
    When I save a draft with a spreadsheet step using the connected account
    Then the saved draft should hold the account but no token or file
    When I try to get a picker token for the connected account
    Then the operation should fail with error "CONNECTION_NOT_FOUND"

  Scenario: An account in use, even only in a draft, cannot be removed
    Given I switch to user "conn-editor@test.com"
    And I save a draft with a spreadsheet step using the connected account
    When I try to remove the connected account
    Then the operation should fail with error "CONNECTION_IN_USE"
    When I discard the automation draft for the account test
    And I try to remove the connected account
    Then the connected account should be gone

  Scenario: Spreadsheet settings of the wrong type are refused, even in a draft
    Given I switch to user "conn-editor@test.com"
    When I try to save a draft whose spreadsheet folder is not readable
    Then the operation should fail with error "AUTOMATION_INVALID_GRAPH"

  Scenario: Removing an account while a draft starts using it never leaves a draft without its account
    Given I switch to user "conn-editor@test.com"
    When the connected account is removed while a draft using it is saved, 10 times
    Then no draft should ever have named a removed account

  Scenario: Another organization cannot see or manage the account
    Given I switch to user "conn-outsider@test.com"
    When I try to remove the connected account
    Then the operation should fail with error "CONNECTION_NOT_FOUND"
    When I try to share the connected account
    Then the operation should fail with error "CONNECTION_NOT_FOUND"

  Scenario: Only a form owner can add earlier responses
    Given I switch to user "conn-editor@test.com"
    When I try to add earlier responses to the spreadsheet step
    Then the operation should fail with error "Access denied"

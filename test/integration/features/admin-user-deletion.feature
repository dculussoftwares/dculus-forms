@Admin @UserDeletion
Feature: Super admin deletes a user
  Refused deletions must leave the account untouched, and an organization the
  user was the only member of goes with them.

  Background:
    Given the database is clean
    And an organization owner "owner@test.com" exists with password "StrongPass123!" and organization "Owner Org"
    And a super admin is signed in

  Scenario: Deletion is refused while the user owns forms, and the account still works
    Given I create a form directly from schema with title "Kept Form"
    When the super admin deletes the organization owner
    Then the deletion is refused with a message containing "still owns 1 form"
    And the organization owner can still sign in with password "StrongPass123!"
    And the owner's organization still exists

  Scenario: Deleting the only member also deletes their organization
    When the super admin deletes the organization owner
    Then the deletion succeeds
    And the organization owner no longer exists
    And the owner's organization no longer exists

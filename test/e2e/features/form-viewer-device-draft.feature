@form-viewer-autosave
Feature: Anonymous respondents keep their answers on this device
  As a respondent who is not signed in
  I want my answers kept in this browser while I fill in a form
  So that a refresh or a closed tab does not lose them

  # The viewer opens in its own browser context with no session, so answers
  # go to localStorage (dculus_device_draft:<formId>), written 800 ms after a
  # change and at once on a page move. Save-and-resume is on by default.

  Background:
    Given I sign in with valid credentials
    When I create a form via GraphQL for device draft restore
    And I publish the form
    Then the form should be published
    When I get the form short URL
    And I navigate to the form viewer with the short URL

  Scenario: Opening a form stores nothing; a typed answer is restored after a reload
    Then no device draft should be stored for the form
    When I fill the viewer input "draft-name" with "Ada Lovelace"
    Then the device draft should hold "Ada Lovelace" for "draft-name"
    When I reload the viewer page
    Then the viewer should show the restored draft notice
    And the viewer input "draft-name" should have value "Ada Lovelace"

  Scenario: A reload reopens the page the respondent was on
    When I fill the viewer input "draft-name" with "Grace Hopper"
    And I click next in the viewer
    Then I should be on viewer page 2 of 2
    When I fill the viewer input "draft-city" with "Arlington"
    Then the device draft should hold "Arlington" for "draft-city"
    When I reload the viewer page
    Then the viewer should show the restored draft notice
    And I should be on viewer page 2 of 2
    And the viewer input "draft-city" should have value "Arlington"
    When I click previous in the viewer
    Then the viewer input "draft-name" should have value "Grace Hopper"

  Scenario: Start over clears the kept answers
    When I fill the viewer input "draft-name" with "Start Over Me"
    Then the device draft should hold "Start Over Me" for "draft-name"
    When I reload the viewer page
    Then the viewer should show the restored draft notice
    When I start over from the restored draft notice
    Then the viewer input "draft-name" should be empty
    And no device draft should be stored for the form
    When I reload the viewer page
    Then the viewer should not show the restored draft notice
    And the viewer input "draft-name" should be empty

  Scenario: Nothing is restored after the form is submitted
    When I fill the viewer input "draft-name" with "Submitted Answer"
    Then the device draft should hold "Submitted Answer" for "draft-name"
    When I click next in the viewer
    And I submit the conditional logic form in the viewer
    Then the viewer should show the thank you screen
    When I reopen the form in the viewer
    Then the viewer should not show the restored draft notice
    And the viewer input "draft-name" should be empty
    And no device draft should be stored for the form
    And the stored response should include values for "draft-name"

@form-viewer-double-submit
Feature: Submitting a form twice creates one response
  As a form owner
  I want a respondent's double click on Submit to send the response once
  So that my responses are not duplicated

  # Each SubmitResponse mutation is slowed down by 1.5 s, so the extra clicks
  # land while the first submit is still in flight.

  Scenario: Double clicking Submit creates exactly one response
    Given I sign in with valid credentials
    When I create a form via GraphQL for the double-submit guard
    And I publish the form
    Then the form should be published
    When I get the form short URL
    And I navigate to the form viewer with the short URL
    And I fill the viewer input "once-answer" with "only once"
    And I start recording viewer submit mutations
    And I click the viewer submit button repeatedly
    Then exactly 1 viewer submit mutation should have been recorded
    And the form should have exactly 1 stored response

@form-viewer-offline-submit
Feature: A submit that gets no answer waits and is sent once
  As a respondent on a weak connection
  I want my submit to wait for the connection instead of failing
  So that my response arrives once, even when a reply is lost

  # Offline at submit (or no reply: dropped connection, 30 s timeout) puts the
  # viewer in a waiting state with a "Send now" button. It retries on the
  # window "online" event and after 5 s / 15 s / 30 s while online. Each
  # attempt carries a submissionKey, kept in sessionStorage under
  # dculus_submission_key:<formId> until it succeeds; the server answers a
  # repeated key with the response it already stored.
  #
  # A "lost reply" lets the SubmitResponse request reach the server, then
  # resets the connection, so the response is stored but the viewer never
  # hears about it.

  Background:
    Given I sign in with valid credentials
    When I create a form via GraphQL for offline submit
    And I publish the form
    Then the form should be published
    When I get the form short URL
    And I navigate to the form viewer with the short URL
    And I fill the viewer input "offline-answer" with "sent when back online"
    And I record the submission key of every viewer submit

  Scenario: Offline at submit, the response is sent once the connection returns
    When the respondent's browser goes offline
    And I press the viewer submit button without waiting for the thank you screen
    Then the viewer should wait for the connection with a Send now button
    And no viewer submit request should have been sent
    And the form should have exactly 0 stored responses
    When the respondent's browser comes back online
    Then the viewer should show the thank you screen
    And the viewer should have sent 1 submit request with one submission key
    And no submission key should be kept for the form
    And the form should have exactly 1 stored response

  Scenario: A reply lost after the server stored the response is retried with the same key
    When the first viewer submit reply is lost after the server stores the response
    And I press the viewer submit button without waiting for the thank you screen
    Then the viewer should wait to retry sending with a Send now button
    And the form should have exactly 1 stored response
    When I press Send now on the waiting notice
    Then the viewer should show the thank you screen
    And the viewer should have sent 2 submit requests with one submission key
    And the stored response should be the one whose reply was lost
    And no submission key should be kept for the form
    And the form should have exactly 1 stored response

  Scenario: Reloading while waiting resends with the key kept before the reload
    When viewer submit replies are lost after the server stores the response until the viewer page reloads
    And I press the viewer submit button without waiting for the thank you screen
    Then the viewer should wait to retry sending with a Send now button
    And the submission key of the waiting submit should be kept for the form
    When I reload the viewer page
    Then the viewer should show the restored draft notice
    And the viewer input "offline-answer" should have value "sent when back online"
    When I submit the conditional logic form in the viewer
    Then the viewer should show the thank you screen
    And every viewer submit request should have carried the key kept before the reload
    And the stored response should be the one whose reply was lost
    And no submission key should be kept for the form
    And the form should have exactly 1 stored response

  Scenario: Send now while still offline keeps waiting without an error
    When the respondent's browser goes offline
    And I press the viewer submit button without waiting for the thank you screen
    Then the viewer should wait for the connection with a Send now button
    When I press Send now on the waiting notice
    Then the viewer should still be waiting for the connection without an error
    And no viewer submit request should have been sent
    And the form should have exactly 0 stored responses
    When the respondent's browser comes back online
    Then the viewer should show the thank you screen
    And the viewer should have sent 1 submit request with one submission key
    And the form should have exactly 1 stored response

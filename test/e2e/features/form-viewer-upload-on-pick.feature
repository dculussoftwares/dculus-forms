@form-viewer-upload-on-pick
Feature: Respondent files upload as soon as they are picked
  As a respondent who is not signed in
  I want a picked file to upload straight away and survive a reload
  So that submitting is quick and a refresh does not lose my file

  # Uploads are held until released, so the "Uploading…" state is visible
  # however fast the backend is. With E2E_STUB_UPLOADS=true (the CI job, whose
  # backend has no bucket) the released upload is answered with a stored key
  # instead of reaching storage; otherwise it goes to the real backend.

  Scenario: A picked file uploads once, survives a reload, and submit uploads nothing more
    Given I sign in with valid credentials
    When I create a form via GraphQL for upload on pick
    And I publish the form
    Then the form should be published
    When I get the form short URL
    And I navigate to the form viewer with the short URL
    And I start recording viewer upload requests
    And I hold viewer upload requests until released
    And I pick the file "Report Final.pdf" for the "pick-file" upload field in the viewer
    Then the file chip should show the upload in progress
    And exactly 1 viewer upload request should have been recorded
    When I release the held viewer uploads
    Then the file chip should finish uploading
    And the device draft should hold an uploaded file key for "pick-file"
    When I reload the viewer page
    Then the viewer should show the restored draft notice
    And the file chip should show a name matching "report-final\.pdf$"
    When I submit the conditional logic form in the viewer
    Then the viewer should show the thank you screen
    And exactly 1 viewer upload request should have been recorded
    And the stored response should hold an uploaded file key for "pick-file"

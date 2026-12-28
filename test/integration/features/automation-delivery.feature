@GraphQL @Automations @AutomationFlows
Feature: What ends up in the spreadsheet

  Background:
    Given an automation workspace with an owner and an editor

  @D1
  Scenario: D1 Two first submissions at once create one file with two rows
    Given a live spreadsheet step whose file could not be created at publish time
    When two responses arrive at the same moment while the provider is slow
    Then there is one spreadsheet holding both responses once

  @D1
  Scenario: D1 A failed delivery is retried without a duplicate row
    Given the owner's account delivers a live spreadsheet step
    And a first response reached the spreadsheet
    When the provider fails the next append once
    Then the response is retried and written exactly once

  @D2
  Scenario: D2 Responses missed while paused are offered and added once
    Given the owner's account delivers a live spreadsheet step
    And a first response reached the spreadsheet
    When two responses arrive while the automation is paused
    Then 2 responses are offered as missing
    And adding them writes each once and nothing more is offered

  @D3
  Scenario: D3 Adding past responses reports progress, can be cancelled, and sends nothing else
    Given a form with 120 past responses and a step behind "only continue if", next to a webhook and an email
    When the owner starts adding past responses and cancels after the first batch
    Then the job stops as cancelled with partial progress
    When the owner adds past responses again
    Then every matching response is in the file once
    And no webhook was called and no email sent

  @D3
  Scenario: D3 Adding past responses resumes after a restart
    Given a backfill that was interrupted by a restart
    When a backend starts
    Then the interrupted backfill finishes without duplicates

  @D4
  Scenario: D4 A spreadsheet deleted at the provider is created again
    Given the owner's account delivers a live spreadsheet step
    And a first response reached the spreadsheet
    When the spreadsheet is deleted at the provider
    Then the next response lands in a new spreadsheet with a header
    And the step links to the new spreadsheet

  @D4
  Scenario: D4 Choosing another account or folder starts a new file
    Given the owner's account delivers a live spreadsheet step
    And a first response reached the spreadsheet
    Then switching to another account writes to a new file in that account
    And choosing a folder starts another new file

  @D4 @Microsoft
  Scenario: D4 Excel rows, a deleted workbook and a revoked Microsoft account
    Given a live Excel step with the owner's Microsoft account
    Then responses are appended below the header of one workbook
    And a deleted workbook is created again
    And revoked Microsoft access fails once and asks to reconnect

  @D5
  Scenario: D5 Every edit of a response adds a row
    Given a live spreadsheet step on edited responses
    When a response is edited twice
    Then the spreadsheet has one row per edit

  @D5
  Scenario: D5 A scheduled summary adds each response once
    Given a live scheduled summary into a spreadsheet
    When the schedule fires twice with a new response in between
    Then every response is in the file once

  @D5
  Scenario: D5 A wait step delivers after the wait
    Given a live spreadsheet step behind a one minute wait
    When a response arrives and the wait passes
    Then the run completes and the response is in the file

  @D5
  Scenario: D5 Only-continue-if and a split into two paths
    Given a live automation that splits on attendance into two spreadsheets
    When one response of each kind arrives
    Then each response is only in the spreadsheet of its path

  @D6
  Scenario: D6 Deleting responses removes their receipts
    Given the owner's account delivers a live spreadsheet step
    And a first response reached the spreadsheet
    When that response is deleted
    Then the step keeps no receipt for it

  @D6
  Scenario: D6 Deleting the form stops its automations
    Given the owner's account delivers a live spreadsheet step
    And a live scheduled summary into a spreadsheet
    When the form is deleted
    Then its automations are paused and a late schedule tick runs nothing

  @D6
  Scenario: D6 A removed step loses its state, a discarded draft does not
    Given the owner's account delivers a live spreadsheet step
    And a first response reached the spreadsheet
    Then discarding a draft keeps the step's file
    And publishing without the step forgets its file and receipts

  @D3
  Scenario: D3 Adding past responses answers at once and counts in the background
    Given the owner's account delivers a live spreadsheet step
    And 3 responses that are not in the file
    Then starting the backfill returns a running job that has not counted yet
    And the finished job has counted 3 of 3

  @D1
  Scenario: D1 An automation holds at most ten spreadsheet steps
    Then ten spreadsheet steps can be published but not eleven

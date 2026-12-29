Feature: Driver Equipment Sessions
  Drivers need reliable daily work sessions that confirm identity, truck assignment, trailer assignment, equipment availability, and session timing while preserving offline-first behavior.

  Background:
    Given the driver is signed in
    And the app has loaded existing driver assignment, shipment, sync, permission, and messaging state
    And no new Firestore collections or mock data are used

  @p0 @session-start @happy-path
  Scenario: Driver starts session
    Given the driver has no active or paused equipment session
    And the driver has an assigned truck
    And the driver has an assigned trailer required for the work session
    And required equipment is available
    When the driver starts a work session
    Then the app saves the session start intent locally first
    And the session status becomes "active"
    And the session start time is captured
    And the driver identity, truck assignment, trailer assignment, and equipment availability confirmation are associated with the session
    And the session sync status is visible as pending, syncing, failed, or synced

  @p0 @blocked @truck
  Scenario: Driver has no assigned truck
    Given the driver has no active or paused equipment session
    And the driver has no assigned truck
    When the driver attempts to start a work session
    Then the session status becomes "blocked"
    And the blocked reason is "missing_truck_assignment"
    And no active session is created
    And the driver sees that a truck assignment is required
    And Dispatch or HQ can identify that truck assignment is missing

  @p0 @blocked @trailer
  Scenario: Driver has no assigned trailer
    Given the driver has no active or paused equipment session
    And the work session requires a trailer
    And the driver has an assigned truck
    And the driver has no assigned trailer
    When the driver attempts to start a work session
    Then the session status becomes "blocked"
    And the blocked reason is "missing_trailer_assignment"
    And no active session is created
    And the driver sees that a trailer assignment is required
    And Dispatch or HQ can identify that trailer assignment is missing

  @p1 @equipment-switch @trailer
  Scenario: Driver changes trailer
    Given the driver has an active equipment session
    And the active session has trailer "trailer_17"
    When the driver changes the trailer to "trailer_22"
    Then the app requires driver confirmation
    And the equipment switch event is saved locally first
    And the event records the previous trailer and new trailer
    And the app does not create a second active session
    And the switch sync status is visible as pending, syncing, failed, or synced

  @p0 @offline @session-start
  Scenario: Driver goes offline during session start
    Given the driver has no active or paused equipment session
    And the driver has valid assignment data cached locally
    And the device loses network connection during session start
    When the driver confirms truck, trailer, and equipment availability
    Then the app saves the session start intent locally first
    And the driver sees "Saved on this device" or equivalent pending-sync copy
    And no session start data is lost if the app is force-closed
    When connectivity is restored
    Then the existing sync engine retries the pending session event
    And the session eventually shows synced or failed with retry available

  @p0 @session-end
  Scenario: Driver ends session
    Given the driver has an active equipment session
    When the driver ends the session
    Then the app saves the session end intent locally first
    And the session status becomes "completed"
    And the session end time is captured
    And the completed session is no longer treated as active
    And the end sync status is visible as pending, syncing, failed, or synced

  @p0 @sync @retry
  Scenario: Session sync retry
    Given a session start, end, or equipment switch event failed to sync due to a recoverable error
    And the local event remains saved on the device
    When the driver taps retry or connectivity is restored
    Then the app retries syncing the same local event
    And the driver does not have to re-enter the session details
    And no duplicate active session is created
    And the event eventually shows synced or remains failed with a clear retry option

  @p0 @dedupe
  Scenario: Duplicate session prevention
    Given the driver already has an "active" equipment session
    When the driver attempts to start another work session
    Then the app prevents a duplicate active session
    And the existing session status is shown
    And no additional active session record is created

  @p1 @trailer-not-required
  Scenario: Trailer not required allows session start without trailer
    Given the driver has no active or paused equipment session
    And the driver has an assigned truck
    And the work session does not require a trailer
    And the driver has no assigned trailer
    When the driver starts a work session
    Then the app indicates that no trailer is required
    And the session can become "active"
    And the session record keeps trailer empty or null with required set to false

  @p1 @permissions @location
  Scenario: Location permission downgraded during session start
    Given the driver has valid truck and trailer assignments
    And Location permission is downgraded or high accuracy is unavailable
    When the driver starts a work session
    Then the app follows the existing permission guardrail behavior
    And the driver sees a clear warning if location context is reduced
    And the app does not crash or silently fail

  @p1 @hq-visibility
  Scenario: Dispatch can see blocked session reason
    Given the driver cannot start a session because required equipment assignment is missing
    When the blocked state is recorded or synced
    Then Dispatch or HQ can identify the session status as "blocked"
    And the blocked reason category identifies the missing assignment
    And no fake equipment assignment is created

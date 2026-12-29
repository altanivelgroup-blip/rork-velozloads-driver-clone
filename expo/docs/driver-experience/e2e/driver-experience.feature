Feature: Veloz Driver experience package
  Drivers need clear messaging, trustworthy document handling, practical settings, and simplified shipment flows while preserving existing production architecture.

  Background:
    Given the driver is signed in
    And the app has loaded existing shipments, conversations, documents, evidence, sync state, and SOS state

  @p0 @messaging @priority
  Scenario: Emergency Ops messages are prioritized above normal shipment messages
    Given the driver has an active Emergency Ops conversation with 1 unread update
    And the driver has a shipment conversation with 3 unread messages
    When the driver opens the Messaging screen
    Then the Emergency Ops conversation appears above the shipment conversation
    And the Emergency Ops unread indicator is visually distinct from the normal unread indicator
    And no HQ, Dealer, Fleet, Roadside, or Trips conversation labels are changed

  @p0 @messaging @offline
  Scenario: Driver sends a message while offline without losing the message
    Given the device has no network connection
    And the driver is viewing a shipment conversation
    When the driver types "Running late due to traffic"
    And taps Send
    Then the message appears immediately in the thread
    And the message status is "SENDING" or "PENDING"
    When network connectivity is restored
    Then the message syncs automatically
    And the latest outbound message shows "SYNCED"

  @p0 @messaging @retry
  Scenario: Driver retries a failed message
    Given the driver sends a message
    And the server returns a recoverable failure
    When the message bubble displays "FAILED • TAP TO RETRY"
    And the driver taps the failed message
    Then the app retries sending the same message body
    And the driver does not have to retype the message

  @p0 @messaging @attachments
  Scenario: Driver attaches a photo to a conversation under weak signal
    Given the network signal is weak
    And the driver is viewing a conversation
    When the driver attaches a photo
    Then the attachment row shows an upload state
    And the driver can distinguish Pending, Uploading, Failed, and Synced states
    And the app remains usable while the attachment uploads

  @p0 @documents @preview
  Scenario: Driver previews an uploaded document
    Given the driver has a saved document in the Secure Document Wallet
    When the driver opens the document
    Then the preview screen shows the document name, type, status, and upload state
    And a supported file displays a preview
    And an unsupported file displays a safe fallback view instead of crashing

  @p0 @documents @annotation @offline
  Scenario: Driver adds a document annotation while offline
    Given the device has no network connection
    And the driver is previewing a document
    When the driver adds a note annotation
    And saves the annotation
    Then the annotation is saved locally with status "pending"
    And the original document file remains unchanged
    When network connectivity is restored
    Then the annotation syncs automatically
    And its status becomes "synced"

  @p0 @pod @review
  Scenario: Driver reviews POD package before submitting delivery
    Given the driver is completing a delivery
    And a delivery photo has been captured
    And a signature has been captured
    When the driver reaches the POD review checkpoint
    Then the app shows delivery photo status
    And the app shows signature status
    And the app shows timestamp and location capture state when available
    And the app blocks final submit only if required POD evidence is missing or failed

  @p0 @permissions @camera
  Scenario: Camera permission denied blocks POD photo capture safely
    Given Camera permission is denied
    And the driver is completing delivery
    When the driver attempts to capture a POD photo
    Then the app shows a Permission Required explanation
    And the app provides an Open Settings action when supported
    And no silent failure or crash occurs

  @p0 @settings @notifications
  Scenario: Driver adjusts notification preferences without disabling emergency awareness
    Given the driver opens Driver Settings
    When the driver turns off non-emergency shipment reminders
    Then shipment reminder preferences are saved
    And Emergency Ops in-app alerts remain enabled
    And the app explains that emergency updates cannot be fully silenced inside the app

  @p1 @settings @theme
  Scenario Outline: Driver changes theme preference
    Given the driver opens Driver Settings
    When the driver selects theme "<theme>"
    Then the app stores the theme preference
    And shipment, SOS, messaging, and document workflow state is unchanged

    Examples:
      | theme         |
      | System        |
      | Dark          |
      | Light         |
      | High Contrast |

  @p1 @settings @maps
  Scenario: Driver preferred map app is used for route launch
    Given the driver has selected Google Maps as preferred navigation app
    And the active shipment has a valid destination
    When the driver taps Navigate
    Then the app attempts to open the route in Google Maps
    And if the app is unavailable, the app falls back to a supported map option with clear copy

  @p1 @flows @pickup
  Scenario: Driver sees the next best pickup action
    Given the driver has an assigned shipment that has not been picked up
    When the driver opens the shipment detail
    Then the primary action matches the next required pickup step
    And completed pickup steps are not repeatedly requested

  @p1 @flows @delivery
  Scenario: Driver sees the next best delivery action
    Given the driver has picked up a shipment and is en route to delivery
    When the driver opens the shipment detail
    Then the primary action matches the next required delivery step
    And the POD review action appears only after required delivery evidence is available

  @p1 @observability @privacy
  Scenario: Driver experience telemetry excludes sensitive content
    Given a driver sends a message with an attachment
    When observability events are emitted
    Then the events include event name, scope, sync state, and error category when applicable
    And the events do not include message body, document contents, signature data, raw GPS coordinates, or secrets

  @p1 @sos @messaging
  Scenario: Driver opens Emergency Ops from an active SOS update
    Given the driver has an active SOS incident
    And Emergency Ops has sent a new update
    When the driver taps Message Emergency Ops
    Then the app opens the existing emergency conversation for that SOS incident
    And the conversation displays Emergency Ops branding
    And acknowledging the alert does not resolve or cancel the SOS incident

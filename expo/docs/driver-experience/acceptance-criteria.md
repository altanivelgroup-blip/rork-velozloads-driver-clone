# Driver Experience Acceptance Criteria

## Messaging

### DX-MSG-001 — Priority ordering
**Given** the driver has Emergency Ops, shipment, and HQ conversations  
**When** the driver opens Messaging  
**Then** Emergency Ops conversations appear before all normal shipment/HQ threads  
**And** unread emergency counts remain visually distinct from normal unread counts.

### DX-MSG-002 — Message clarity
**Given** the driver sends a message under weak or no signal  
**When** the message has not reached the server  
**Then** the message appears immediately as pending/sending  
**And** a failed message can be retried without retyping.

### DX-MSG-003 — Attachment clarity
**Given** the driver attaches a photo or document to a conversation  
**When** upload is pending, syncing, failed, or complete  
**Then** the attachment row clearly communicates that status  
**And** the driver never has to guess whether the attachment uploaded.

### DX-MSG-004 — Emergency branding preservation
**Given** an Emergency Ops conversation opens from an active SOS incident  
**When** the conversation loads  
**Then** it displays Emergency Ops branding, the Emergency Ops badge, and emergency-specific empty state copy  
**And** HQ, Dealer, Trips, Roadside, and Fleet labels are unchanged.

## Document preview and annotation

### DX-DOC-001 — Safe preview
**Given** the driver opens a document from the Secure Document Wallet  
**When** the file is available locally or remotely  
**Then** the app presents a preview with file name/type/status and safe fallback text if preview is unsupported.

### DX-DOC-002 — Immutable source file
**Given** the driver annotates a document  
**When** the annotation is saved  
**Then** the original uploaded file remains unchanged  
**And** annotations are stored as metadata linked to the document.

### DX-DOC-003 — Offline annotation
**Given** the driver is offline  
**When** the driver adds notes/highlights/rejection reasons to a document  
**Then** annotation metadata is queued locally  
**And** syncs when connectivity returns.

### DX-DOC-004 — POD confidence
**Given** the driver completes delivery with POD photo and signature  
**When** the driver reviews the POD package  
**Then** the photo, signature, timestamp, location status, and upload state are visible before final submission.

## Driver settings

### DX-SET-001 — Notifications
**Given** the driver opens notification settings  
**When** they toggle categories  
**Then** SOS/emergency alerts cannot be fully silenced inside the app  
**And** normal dispatch/reminder preferences can be adjusted.

### DX-SET-002 — Theme
**Given** the driver changes theme preference  
**When** they select System, Dark, Light, or High Contrast  
**Then** the app applies the preference consistently without changing workflow state.

### DX-SET-003 — Map preferences
**Given** the driver chooses preferred navigation settings  
**When** they start a route  
**Then** the selected map app and route preferences are used where supported  
**And** unsupported preferences fail safely with user-readable fallback copy.

## Simplified flows

### DX-FLOW-001 — Next best action
**Given** a shipment is active  
**When** the driver opens the dashboard or shipment detail  
**Then** the primary action reflects the next required step: navigate, check in, pickup photos, BOL, route, delivery photos, signature, submit POD.

### DX-FLOW-002 — Reduced repeated entry
**Given** a driver has already saved truck/profile/document data  
**When** related forms are opened again  
**Then** saved values are prefilled  
**And** the driver only edits changed fields.

### DX-FLOW-003 — Permission-safe critical actions
**Given** a critical action requires Camera, Location, or Notifications  
**When** the required permission is missing  
**Then** the app shows a clear reason-for-access prompt or settings link  
**And** blocks the unsafe action without crashing.

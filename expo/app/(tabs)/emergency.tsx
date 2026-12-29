import React from 'react';
import { useActiveSos } from '@/providers/emergencyCommand';
import { EmergencyWorkspace } from '@/app/emergency';

/**
 * Persistent Emergency section in the bottom navigation. When the driver has
 * an active (unresolved) SOS case it opens straight into that case — showing
 * the HQ acknowledgment, status, and Emergency Ops timeline — so they can
 * always return to it. With no active case it shows the Emergency entry so the
 * existing SOS activation flow still works.
 */
export default function EmergencyTab() {
  const { activeSosId } = useActiveSos();
  return <EmergencyWorkspace initialSosId={activeSosId} autoActive />;
}

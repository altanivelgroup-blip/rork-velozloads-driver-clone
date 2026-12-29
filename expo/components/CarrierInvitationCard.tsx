import React, { useEffect, useState } from 'react';
import { TextInput, View } from 'react-native';
import { sendEmailVerification } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { getFirebaseAuth, getFirebaseFunctions } from '@/services/firebase';
import { useAppearance } from '@/providers/appearance';
import { useLanguage } from '@/providers/language';
import { Text as NativeText } from 'react-native';
import { ActionButton, Card, getUiStyles } from '@/components/ui';

type Membership = { organizationName: string; status: string; organizationStatus: string };
type Preview = { organizationName: string; role: string; expiresAt: number };
type Response = Partial<Preview> & { status?: string; membership?: Membership | null };
const call = (data: Record<string, unknown>) => httpsCallable<Record<string, unknown>, Response>(getFirebaseFunctions(), 'redeemOrganizationTeamInvitation')(data);

/** Optional carrier affiliation; independent-driver registration stays unchanged. */
export function CarrierInvitationCard() {
  const { palette, mode } = useAppearance();
  const { t } = useLanguage();
  const styles = getUiStyles(mode);
  const [code, setCode] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [membership, setMembership] = useState<Membership | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (!expanded) return;
    let alive = true;
    call({ action: 'myCarrier' }).then(({data}) => { if (alive) setMembership(data.membership ?? null); }).catch(() => { if (alive) setMessage('Carrier membership could not be loaded.'); });
    return () => { alive = false; };
  }, [expanded]);
  async function run(action: 'inspect' | 'accept' | 'decline' | 'verify') {
    setBusy(true); setMessage('');
    try {
      const current = getFirebaseAuth().currentUser;
      if (!current) throw new Error('Sign in to continue.');
      await current.reload();
      if (action === 'verify') {
        if (!current.emailVerified) await sendEmailVerification(current);
        setMessage(current.emailVerified ? 'Email already verified.' : 'Verification email sent. Open it, then review your invitation.'); return;
      }
      if (!current.emailVerified) throw new Error('Verify your invited email before accepting.');
      await current.getIdToken(true);
      const { data } = await call({ action, code });
      if (action === 'inspect' && data.organizationName && data.role === 'DRIVER' && typeof data.expiresAt === 'number') setPreview({ organizationName: data.organizationName, role: data.role, expiresAt: data.expiresAt });
      else if (action === 'accept' || action === 'decline') {
        setCode(''); setPreview(null);
        setMessage(data.status === 'accepted' ? 'Carrier invitation accepted.' : 'Invitation declined.');
        if (data.status === 'accepted') setMembership((await call({ action: 'myCarrier' })).data.membership ?? null);
      } else throw new Error('This invitation is not a driver invitation.');
    } catch (e) { setPreview(null); setMessage(e instanceof Error ? e.message : 'Invitation unavailable.'); }
    finally { setBusy(false); }
  }
  return <Card>
    <ActionButton label={t(expanded ? 'Close carrier invitations' : 'Carrier invitations')} tone="blue" onPress={() => setExpanded(!expanded)} />
    {expanded && <View style={{ gap: 10, marginTop: 10 }}>
      <NativeText style={styles.muted}>{t('Joining a carrier does not change your driver approval, documents or active shipments.')}</NativeText>
      {membership && <NativeText style={{ color: palette.ink, fontWeight: '700' }}>{membership.organizationName} · {membership.status} · {membership.organizationStatus}</NativeText>}
      <TextInput accessibilityLabel={t('Invitation code')} placeholder={t('Invitation code')} placeholderTextColor={palette.muted} value={code} onChangeText={v => { setCode(v); setPreview(null); }} autoCapitalize="none" autoCorrect={false} editable={!busy} style={{ color: palette.ink, borderColor: palette.line, borderWidth: 1, borderRadius: 10, padding: 12 }} />
      {busy ? <NativeText style={styles.muted}>{t('Please wait…')}</NativeText> : preview ? <>
        <NativeText style={{ color: palette.ink, fontWeight: '700' }}>{preview.organizationName} · {t('Driver')}</NativeText>
        <ActionButton label={t('Accept invitation')} tone="blue" onPress={() => void run('accept')} />
        <ActionButton label={t('Decline invitation')} tone="black" onPress={() => void run('decline')} />
      </> : <>
        <ActionButton label={t('Verify email')} tone="black" onPress={() => void run('verify')} />
        {!!code.trim() && <ActionButton label={t('Review invitation')} tone="blue" onPress={() => void run('inspect')} />}
      </>}
      {!!message && <NativeText accessibilityLiveRegion="polite" style={{ color: palette.ink }}>{t(message)}</NativeText>}
    </View>}
  </Card>;
}

import { useAppearance } from '@/providers/appearance';
import { appearanceTokens, buildAppearanceVariants, legacyColor } from '@/constants/appearance';
import React, { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { ActionButton, getUiStyles } from '@/components/ui';
import { LocalizedText as Text } from '@/components/LocalizedText';

import { useLanguage } from '@/providers/language';
import { OPERATING_TYPES, COMPENSATION_TYPES, OPERATING_LABELS, COMPENSATION_LABELS, parseDriverClassification, type OperatingType, type CompensationType, type DriverClassification } from '@/utils/driverClassification';

const labelStyleVariants = buildAppearanceVariants((appearanceMode) => { const { palette, statusColors, glow, shadow } = appearanceTokens(appearanceMode); return { marginTop: 16, marginBottom: 8, fontSize: 12, fontWeight: '900' as const, color: palette.muted }; });

function Choices<T extends string>({ values, labels, selected, onChange, disabled }: {
  values: readonly T[]; labels: Record<T, string>; selected: T | ''; onChange: (value: T) => void; disabled?: boolean;
}) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const { t } = useLanguage();
  return (
    <View style={{ gap: 8 }}>
      {values.map(value => (
        <Pressable key={value} accessibilityRole="radio" accessibilityState={{ selected: selected === value, disabled }} disabled={disabled}
          onPress={() => onChange(value)}
          style={{ paddingHorizontal: 14, paddingVertical: 12, borderRadius: 12, borderWidth: 1,
            borderColor: selected === value ? palette.cyan : palette.hairline,
            backgroundColor: selected === value ? legacyColor(appearanceMode, 'rgba(34,211,238,0.18)') : legacyColor(appearanceMode, 'rgba(15,26,46,0.55)') }}>
          <Text style={{ color: selected === value ? palette.cyan : palette.chrome, fontWeight: '900', fontSize: 13 }}>{t(labels[value])}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function DriverClassificationFields({ operatingType, compensationType, setOperatingType, setCompensationType, disabled }: {
  operatingType: OperatingType | ''; compensationType: CompensationType | '';
  setOperatingType: (value: OperatingType) => void; setCompensationType: (value: CompensationType) => void; disabled?: boolean;
}) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const labelStyle = labelStyleVariants[appearanceMode];
  const styles = getUiStyles(appearanceMode);
  const { t } = useLanguage();
  return (
    <View>
      <Text style={labelStyle}>{t('How do you operate?')}</Text>
      <Choices values={OPERATING_TYPES} labels={OPERATING_LABELS} selected={operatingType} onChange={setOperatingType} disabled={disabled} />
      <Text style={labelStyle}>{t('How are you compensated?')}</Text>
      <Choices values={COMPENSATION_TYPES} labels={COMPENSATION_LABELS} selected={compensationType} onChange={setCompensationType} disabled={disabled} />
      <Text style={[styles.muted, { marginTop: 8 }]}>{t('Choose the arrangement that reflects your actual carrier and payment relationship. This does not verify authority or change approval.')}</Text>
    </View>
  );
}

export function DriverClassificationEditor({ current, onSave }: { current?: DriverClassification; onSave: (value: DriverClassification) => Promise<void> }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const styles = getUiStyles(appearanceMode);
  const { t } = useLanguage();
  const persisted = parseDriverClassification(current);
  const [operatingType, setOperatingType] = useState<OperatingType | ''>(persisted?.operatingType ?? '');
  const [compensationType, setCompensationType] = useState<CompensationType | ''>(persisted?.compensationType ?? '');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<'saved' | 'error' | null>(null);
  useEffect(() => {
    setOperatingType(persisted?.operatingType ?? '');
    setCompensationType(persisted?.compensationType ?? '');
  }, [persisted?.operatingType, persisted?.compensationType]);
  const draft = parseDriverClassification({ operatingType, compensationType });
  const changed = !!draft && (draft.operatingType !== persisted?.operatingType || draft.compensationType !== persisted?.compensationType);
  const save = async () => {
    if (!draft || saving || !changed) return;
    setSaving(true);
    setFeedback(null);
    try { await onSave(draft); setFeedback('saved'); }
    catch { setFeedback('error'); }
    finally { setSaving(false); }
  };
  return (
    <View>
      <DriverClassificationFields operatingType={operatingType} compensationType={compensationType}
        setOperatingType={value => { setOperatingType(value); setFeedback(null); }}
        setCompensationType={value => { setCompensationType(value); setFeedback(null); }} disabled={saving} />
      <View style={{ marginTop: 12 }}>
        <ActionButton label={t(saving ? 'Saving classification…' : 'Save driver classification')} tone="blue" disabled={saving || !changed} onPress={() => { void save(); }} />
      </View>
      {feedback === 'saved' ? <Text style={[styles.muted, { marginTop: 8, color: palette.green }]}>{t('Driver classification saved.')}</Text> : null}
      {feedback === 'error' ? <Text style={[styles.muted, { marginTop: 8, color: palette.red }]}>{t('Classification could not be saved. Your existing profile is unchanged. Please try again.')}</Text> : null}
    </View>
  );
}

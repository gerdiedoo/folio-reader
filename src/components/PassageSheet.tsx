import { sentenceRange } from '../lib/passageSelection';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { F, type } from '../theme';
import { AppPalette, useAppTheme } from '../AppTheme';
import { HighlightEntry } from '../types';
import { HIGHLIGHT_COLORS, highlightTextStyle } from '../lib/highlights';
import { Icon } from './ui/Icon';
import { ModalShell } from './ui/ModalShell';

interface PassageSheetProps {
  /** The paragraph the user long-pressed. */
  text: string;
  /** Text to pre-select (an existing highlight, or the default suggestion). */
  initialSelection?: string;
  /** Present when the user tapped an already-saved highlight. */
  existing?: HighlightEntry | null;
  onClose: () => void;
  onHighlight: (selected: string, color: (typeof HIGHLIGHT_COLORS)[number]) => Promise<boolean>;
  onSaveNote: (selected: string, color: (typeof HIGHLIGHT_COLORS)[number], note: string) => Promise<boolean>;
  onDefine: (word: string, context: string) => void;
  onCopy: (selected: string) => void;
  onDelete?: () => Promise<boolean>;
}

interface Token {
  start: number;
  end: number; // exclusive
  word: string;
  gap: string;
}

interface PassageWordProps {
  token: Token;
  index: number;
  selected: boolean;
  selectedStyle: object;
  onPressWord: (index: number) => void;
}

const PassageWord = React.memo<PassageWordProps>(
  ({ token, index, selected, selectedStyle, onPressWord }) => {
    const handlePress = useCallback(() => onPressWord(index), [index, onPressWord]);
    return (
      <Text onPress={handlePress} accessibilityRole="button" accessibilityState={{ selected }} style={selected ? selectedStyle : undefined}>
        {token.gap}
        {token.word}
      </Text>
    );
  }
);

/**
 * React Native has no browser-style text selection with a floating toolbar, so
 * the reader opens this sheet on long-press. Tap a word to start a selection and
 * a second word to extend it; the actions below then apply to the selected range.
 */
export const PassageSheet: React.FC<PassageSheetProps> = ({
  text,
  initialSelection,
  existing,
  onClose,
  onHighlight,
  onSaveNote,
  onDefine,
  onCopy,
  onDelete,
}) => {
  const colors = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const tokens = useMemo<Token[]>(() => {
    const out: Token[] = [];
    const re = /\S+/g;
    let cursor = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const end = m.index + m[0].length;
      out.push({ start: m.index, end, word: m[0], gap: text.slice(cursor, m.index) });
      cursor = end;
    }
    return out;
  }, [text]);

  const initialRange = useMemo<{ a: number; b: number } | null>(() => {
    const target = initialSelection || existing?.text;
    if (!target) return null;
    const idx = text.indexOf(target);
    if (idx < 0) return null;
    const end = idx + target.length;
    let first = -1;
    let last = -1;
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (token.start >= end) break;
      if (token.end > idx) {
        if (first < 0) first = i;
        last = i;
      }
    }
    return first >= 0 ? { a: first, b: last } : null;
  }, [text, tokens, initialSelection, existing]);

  const [range, setRange] = useState<{ a: number; b: number } | null>(initialRange);
  const [activeColor, setActiveColor] = useState(
    HIGHLIGHT_COLORS.find((c) => c.name === existing?.colorName) ?? HIGHLIGHT_COLORS[0]
  );
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState(existing?.note ?? '');
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const commit = async (operation: () => Promise<boolean>) => {
    if (pending.current) return;
    pending.current = true; setSaving(true);
    try { await operation(); }
    finally { pending.current = false; setSaving(false); }
  };

  const selected = range ? text.slice(tokens[range.a].start, tokens[range.b].end) : '';
  const hasSelection = selected.length > 0;

  const onWordPress = useCallback((i: number) => {
    if (pending.current) return;
    setRange((prev) => {
      if (!prev) return { a: i, b: i };
      if (prev.a === prev.b && prev.a !== i) return { a: Math.min(prev.a, i), b: Math.max(prev.a, i) };
      return { a: i, b: i };
    });
  }, []);

  const handleDefine = () => {
    const first = selected.split(/\s+/)[0] || '';
    const word = first.replace(/^[^A-Za-z0-9\u00C0-\u024F]+|[^A-Za-z0-9\u00C0-\u024F]+$/g, '');
    onDefine(word, selected);
  };

  const handleSaveNote = () => {
    if (!note.trim() || !hasSelection) return;
    return commit(() => onSaveNote(selected, activeColor, note.trim()));
  };

  const selectedStyle = useMemo(
    () => highlightTextStyle(activeColor.hex),
    [activeColor.hex]
  );
  const rendered = tokens.map((token, index) => (
    <PassageWord
      key={index}
      token={token}
      index={index}
      selected={range ? index >= range.a && index <= range.b : false}
      selectedStyle={selectedStyle}
      onPressWord={onWordPress}
    />
  ));

  return (
    <ModalShell onClose={onClose} align="bottom" maxWidth={560} cardStyle={{ maxHeight: '86%' }}>
      <View style={styles.handle} />
      <View style={styles.titleRow}>
        <Text style={styles.title}>{existing ? 'Highlight' : 'Select Passage'}</Text>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close passage selection" style={styles.closeBtn}>
          <Icon name="close" size={20} color={colors.muted} />
        </Pressable>
      </View>
      <Text style={styles.hint}>
        Tap a word to start, then tap another to extend the selection.
      </Text>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingHorizontal: 16 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Select entire passage" disabled={saving || !tokens.length} onPress={() => { if (!pending.current && tokens.length) setRange({ a: 0, b: tokens.length - 1 }); }} style={{ minHeight: 44, justifyContent: 'center' }}><Text style={{ ...type.labelSm, color: colors.primary }}>Select passage</Text></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Select sentence" disabled={saving || !tokens.length} onPress={() => { if (!pending.current) setRange(sentenceRange(tokens.map(token => token.word), range?.a)); }} style={{ minHeight: 44, justifyContent: 'center' }}><Text style={{ ...type.labelSm, color: colors.primary }}>Sentence</Text></Pressable>
        {range && <Pressable accessibilityRole="button" accessibilityLabel="Clear passage selection" disabled={saving} onPress={() => { if (!pending.current) setRange(null); }} style={{ minHeight: 44, justifyContent: 'center' }}><Text style={{ ...type.labelSm, color: colors.primary }}>Clear</Text></Pressable>}
      </View>
      {range && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingHorizontal: 16 }}>
        <Text accessibilityLiveRegion="polite" style={{ ...type.bodySm, color: colors.muted }}>Words {range.a + 1}–{range.b + 1} of {tokens.length}</Text>
        {[{ label: 'Extend selection backward', change: -1 }, { label: 'Extend selection forward', change: 1 }].map(action => <Pressable key={action.label} accessibilityRole="button" accessibilityLabel={action.label} disabled={saving} onPress={() => { if (!pending.current) setRange(previous => previous ? { a: action.change < 0 ? Math.max(0, previous.a - 1) : previous.a, b: action.change > 0 ? Math.min(tokens.length - 1, previous.b + 1) : previous.b } : null); }} style={{ minHeight: 44, justifyContent: 'center' }}><Text style={{ ...type.labelSm, color: colors.primary }}>{action.change < 0 ? '← Extend' : 'Extend →'}</Text></Pressable>)}
      </View>}
      <ScrollView style={styles.passageScroll} contentContainerStyle={styles.passageBox} keyboardShouldPersistTaps="handled">
        <Text style={styles.passage}>{rendered}</Text>
      </ScrollView>

      <View style={styles.actions}>
        {saving ? <Text accessibilityLiveRegion="polite" style={styles.colorLabel}>Saving changes…</Text> : null}
        <View style={styles.colorRow}>
          {HIGHLIGHT_COLORS.map((c) => (
            <Pressable
              key={c.name}
              onPress={() => setActiveColor(c)}
              disabled={saving}
              accessibilityRole="button"
              accessibilityState={{ selected: activeColor.name === c.name }}
              accessibilityLabel={`${c.label} highlight color`}
              style={[
                styles.colorDot,
                { backgroundColor: c.hex },
                activeColor.name === c.name && styles.colorDotActive,
              ]}
            />
          ))}
          <Text style={styles.colorLabel}>{activeColor.label}</Text>
        </View>

        <View style={styles.buttonRow}>
          <ActionButton
            icon="format_ink_highlighter"
            label="Highlight"
            disabled={!hasSelection || saving}
            onPress={() => commit(() => onHighlight(selected, activeColor))}
          />
          <ActionButton
            icon="edit_note"
            label="Note"
            disabled={!hasSelection || saving}
            active={noteOpen}
            onPress={() => setNoteOpen((o) => !o)}
          />
          <ActionButton icon="menu_book" label="Define" disabled={!hasSelection || saving} onPress={handleDefine} />
          <ActionButton
            icon="content_copy"
            label="Copy"
            disabled={saving || (!hasSelection && !existing)}
            onPress={() => onCopy(selected || existing?.text || '')}
          />
          {existing && onDelete ? (
            <ActionButton icon="delete" label="Delete" danger disabled={saving} onPress={() => commit(onDelete)} />
          ) : null}
        </View>

        {noteOpen && (
          <View style={{ gap: 8 }}>
            <TextInput
              autoFocus
              multiline
              value={note}
              accessibilityLabel="Reflection note"
              editable={!saving}
              onChangeText={setNote}
              placeholder="Add reflection or marginalia note..."
              placeholderTextColor={colors.muted}
              style={styles.noteInput}
            />
            <View style={styles.noteButtons}>
              <Pressable onPress={() => setNoteOpen(false)} disabled={saving} style={{ padding: 8 }}>
                <Text style={styles.cancel}>Cancel</Text>
              </Pressable>
              <Pressable onPress={handleSaveNote} disabled={saving || !note.trim() || !hasSelection} accessibilityRole="button" accessibilityLabel="Save reflection note" accessibilityState={{ disabled: saving || !note.trim() || !hasSelection, busy: saving }} style={styles.saveNote}>
                <Text style={styles.saveNoteText}>{saving ? 'Saving…' : 'Save Note'}</Text>
              </Pressable>
            </View>
          </View>
        )}
      </View>
    </ModalShell>
  );
};

const ActionButton: React.FC<{
  icon: React.ComponentProps<typeof Icon>['name'];
  label: string;
  onPress: () => void;
  disabled?: boolean;
  active?: boolean;
  danger?: boolean;
}> = ({ icon, label, onPress, disabled, active, danger }) => {
  const colors = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled), selected: Boolean(active) }}
      style={[
        styles.action,
        active && { backgroundColor: colors.primaryFixed },
        disabled && { opacity: 0.4 },
      ]}
    >
      <Icon name={icon} size={20} color={danger ? colors.danger : colors.primary} />
      <Text style={[styles.actionLabel, danger && { color: colors.danger }]}>{label}</Text>
    </Pressable>
  );
};

const createStyles = (colors: AppPalette) => StyleSheet.create({
  handle: {
    width: 40,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.secondaryFixedDim,
    alignSelf: 'center',
    marginTop: 12,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  title: { ...type.headlineSm, color: colors.onSurface },
  closeBtn: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  hint: { ...type.bodySm, color: colors.muted, paddingHorizontal: 20, paddingBottom: 8 },
  passageScroll: { maxHeight: 240, flexGrow: 0, flexShrink: 1 },
  passageBox: {
    marginHorizontal: 16,
    padding: 14,
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSoft,
  },
  passage: { fontFamily: F.serif, fontSize: 18, lineHeight: 28, color: colors.onSurface },
  actions: { padding: 16, gap: 12 },
  colorRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  colorDot: { width: 48, height: 48, borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  colorDotActive: { borderWidth: 2, borderColor: colors.primary, transform: [{ scale: 1.1 }] },
  colorLabel: { ...type.labelMd, color: colors.muted, marginLeft: 4 },
  buttonRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  action: {
    flexGrow: 1,
    flexBasis: 48,
    minHeight: 48,
    alignItems: 'center',
    gap: 2,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: colors.surfaceContainer,
  },
  actionLabel: { fontFamily: F.sansSemi, fontSize: 11, color: colors.onSurface },
  noteInput: {
    minHeight: 64,
    maxHeight: 120,
    padding: 10,
    borderRadius: 10,
    backgroundColor: colors.white,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    fontFamily: F.sans,
    fontSize: 13,
    color: colors.onSurface,
    textAlignVertical: 'top',
  },
  noteButtons: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8 },
  cancel: { fontFamily: F.sans, fontSize: 12, color: colors.muted },
  saveNote: { backgroundColor: colors.primaryContainer, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8 },
  saveNoteText: { fontFamily: F.sansSemi, fontSize: 12, color: '#fff' },
});

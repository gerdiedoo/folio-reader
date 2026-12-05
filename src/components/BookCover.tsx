import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useMemo, useState } from 'react';
import { Image, Pressable, StyleProp, StyleSheet, Text, useWindowDimensions, View, ViewStyle } from 'react-native';
import { F, type } from '../theme';
import { Book, CoverTint } from '../types';
import { useAppTheme, type AppPalette } from '../AppTheme';
import { normalizeCoverTint } from '../lib/bookCover';
import { Icon } from './ui/Icon';
import { ModalShell } from './ui/ModalShell';
import { CoverIllustration } from './CoverIllustration';

export type ClothTint = CoverTint;

export const CLOTH: Record<ClothTint, { bg: string; fg: string }> = {
  parchment: { bg: '#f4efe6', fg: '#1c1c18' },
  terracotta: { bg: '#edd9ce', fg: '#390c00' },
  sage: { bg: '#e2eadf', fg: '#1c2e19' },
  slate: { bg: '#31302c', fg: '#f4f0e9' },
};

interface BookCoverProps {
  book: Pick<Book, 'title' | 'author' | 'coverUrl' | 'coverAlt' | 'coverTint'>;
  style: 'image' | 'typographic';
  fallback?: 'illustration' | 'typographic';
  /** Overrides cover URL (used by the live preview in the cover editor). */
  uriOverride?: string;
  tint?: ClothTint;
  /** Compact = featured card / editor preview; regular = library grid. */
  size?: 'compact' | 'regular';
  variant?: 'default' | 'library';
  badge?: { kind: 'read' } | { kind: 'percent'; value: number };
  inLibrary?: boolean;
  onEdit?: () => void;
  containerStyle?: StyleProp<ViewStyle>;
}

export const SpineShadow: React.FC<{ width?: number }> = ({ width = 10 }) => (
  <LinearGradient
    pointerEvents="none"
    colors={['rgba(28,28,24,0.25)', 'rgba(28,28,24,0.05)', 'rgba(28,28,24,0)']}
    start={{ x: 0, y: 0 }}
    end={{ x: 1, y: 0 }}
    style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width, zIndex: 10 }}
  />
);

/** Publisher artwork, a bundled illustration, or an explicitly selected cloth binding. */
export function ExpandableCover(props: BookCoverProps) {
  const [open, setOpen] = useState(false);
  const { width, height } = useWindowDimensions();
  const palette = useAppTheme();
  const previewWidth = Math.min(width - 48, height * 0.4, 440);
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel={`Enlarge cover of ${props.book.title}`} onPress={() => setOpen(true)}>
      <BookCover {...props} />
    </Pressable>
    {open && <ModalShell onClose={() => setOpen(false)} maxWidth={previewWidth + 18} cardStyle={{ padding: 8, alignItems: 'center' }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Close enlarged cover" onPress={() => setOpen(false)}
        style={{ alignSelf: 'flex-end', minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="close" size={22} color={palette.onSurface} />
      </Pressable>
      <BookCover {...props} enlarged inLibrary={false} containerStyle={{ width: previewWidth, aspectRatio: 2 / 3 }} />
    </ModalShell>}
  </>;
}

export const BookCover: React.FC<BookCoverProps & { enlarged?: boolean }> = ({
  book,
  style,
  fallback = 'illustration',
  uriOverride,
  tint,
  size = 'regular',
  variant = 'default',
  badge,
  inLibrary = false,
  onEdit,
  enlarged,
  containerStyle,
}) => {
  const colors = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const uri = uriOverride ?? book.coverUrl;
  const [failedUri, setFailedUri] = useState<string | null>(null);

  useEffect(() => setFailedUri(null), [uri]);

  const showIllustration = !uri || failedUri === uri;
  const showTypographic = style === 'typographic' || fallback === 'typographic' && showIllustration;
  const compact = size === 'compact';
  const library = variant === 'library';
  const palette = CLOTH[normalizeCoverTint(tint ?? book.coverTint)];

  const cover = (
    <View style={[styles.cover, library ? styles.libraryArtwork : containerStyle]}>
      {showTypographic ? (
        <View
          style={[
            styles.cloth,
            { backgroundColor: palette.bg, padding: compact ? 8 : 12 },
          ]}
        >
          <SpineShadow width={compact ? 8 : 10} />
          <View style={[styles.frame, { borderColor: palette.fg }]} />
          <View style={[styles.rule, { backgroundColor: palette.fg, width: compact ? 18 : 32 }]} />
          <View style={styles.titleBlock}>
            <Text
              style={[
                styles.title,
                { color: palette.fg, fontSize: compact ? 12 : 16, lineHeight: compact ? 15 : 20 },
              ]}
              numberOfLines={5}
            >
              {book.title}
            </Text>
            <Text
              style={[
                styles.author,
                { color: palette.fg, fontSize: compact ? 10 : 13, marginTop: compact ? 2 : 4 },
              ]}
              numberOfLines={2}
            >
              {book.author}
            </Text>
          </View>
          <Icon name="auto_stories" size={compact ? 13 : 16} color={palette.fg} style={{ opacity: 0.45 }} />
        </View>
      ) : showIllustration ? (
        <CoverIllustration title={book.title} author={book.author} compact={compact} />
      ) : (
        <View style={StyleSheet.absoluteFill}>
          <Image
            source={{ uri }}
            accessibilityLabel={book.coverAlt}
            style={styles.image}
            resizeMode={enlarged ? 'contain' : 'cover'}
            onError={() => setFailedUri(uri)}
          />
          {!library && !enlarged && <SpineShadow />}
        </View>
      )}

      {inLibrary && <View pointerEvents="none" accessible accessibilityLabel="In your library" style={styles.libraryOwnership}>
        <Icon name="library_add_check" size={16} color={colors.primary} />
      </View>}

      {badge ? (
        badge.kind === 'read' ? (
          <View style={[styles.badge, { backgroundColor: colors.tertiaryContainer }]}>
            <Icon name="done" size={12} color="#ffe2c2" />
            <Text style={[styles.badgeText, { color: '#ffe2c2' }]}>Read</Text>
          </View>
        ) : (
          <View style={[styles.badge, library && styles.libraryBadge, { backgroundColor: colors.surface }]}>
            <Text style={[styles.badgeText, library && styles.libraryBadgeText, { color: colors.onSurface }]}>{badge.value}%</Text>
          </View>
        )
      ) : null}

      {onEdit ? (
        <Pressable
          onPress={onEdit}
          hitSlop={6}
          accessibilityLabel="Customize thumbnail"
          style={[styles.edit, compact ? { width: 24, height: 24 } : null]}
        >
          <Icon name="palette" size={compact ? 13 : 14} color={colors.muted} />
        </Pressable>
      ) : null}
    </View>
  );
  return library ? <View style={[styles.libraryCover, containerStyle]}>{cover}</View> : cover;
};

const createStyles = (colors: AppPalette) => StyleSheet.create({
  cover: {
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: colors.surfaceHighest,
    elevation: 3,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
  },
  libraryCover: {
    borderRadius: 8,
    backgroundColor: colors.surfaceHighest,
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.14,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 4 },
  },
  libraryArtwork: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderRadius: 8, elevation: 0, shadowOpacity: 0 },
  libraryOwnership: { position: 'absolute', left: 6, top: 6, width: 26, height: 26, borderRadius: 6, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', zIndex: 20 },
  libraryBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  libraryBadgeText: { fontFamily: F.sansSemi, fontSize: 11, lineHeight: 14, letterSpacing: 0.1 },
  image: { width: '100%', height: '100%' },
  cloth: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(220,193,184,0.4)',
  },
  frame: {
    position: 'absolute',
    top: 6,
    left: 6,
    right: 6,
    bottom: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 4,
    opacity: 0.25,
  },
  rule: { height: 2, opacity: 0.3, marginTop: 4 },
  titleBlock: { alignItems: 'center', paddingHorizontal: 4 },
  title: { fontFamily: F.serifSemi, textAlign: 'center' },
  author: { fontFamily: F.serifItalic, textAlign: 'center', opacity: 0.75 },
  badge: {
    position: 'absolute',
    top: 8,
    right: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    zIndex: 20,
  },
  badgeText: { ...type.labelSm },
  edit: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.surfaceContainer,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 20,
  },
});

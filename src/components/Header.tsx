import React, { useEffect, useRef } from 'react';
import { Animated, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { colors, type } from '../theme';
import { useAppTheme } from '../AppTheme';
import { useReducedMotion } from '../MotionPreferences';
import { TabType } from '../types';
import { Icon } from './ui/Icon';

export const HEADER_HEIGHT = 64;

interface HeaderProps {
  communityEntry?: React.ReactNode;
  activeTab: TabType;
  onTabChange: (tab: TabType) => void;
  onOpenSearch: () => void;
  onOpenProfile: () => void;
  visible?: boolean;
  userAvatar?: string;
  showBookDetails?: boolean;
  bookActionsOpen?: boolean;
  onToggleBookActions?: () => void;
  onBackFromDetails?: () => void;
}

const TITLES: Record<TabType, string> = {
  library: 'Library',
  reading: 'Reader View',
  notebook: 'Notebook',
  settings: 'Settings',
  profile: 'Profile',
};

export const Header: React.FC<HeaderProps> = ({
  activeTab, communityEntry,
  onTabChange,
  onOpenSearch,
  onOpenProfile,
  visible = true,
  userAvatar,
  showBookDetails, bookActionsOpen, onToggleBookActions,
  onBackFromDetails,
}) => {
  const insets = useSafeAreaInsets();
  const palette = useAppTheme();
  const reducedMotion = useReducedMotion();
  const total = HEADER_HEIGHT + insets.top;
  const anim = useRef(new Animated.Value(visible ? 0 : 1)).current;

  useEffect(() => {
    anim.stopAnimation();
    if (reducedMotion) { anim.setValue(visible ? 0 : 1); return; }
    const transition = Animated.timing(anim, { toValue: visible ? 0 : 1, duration: 260, useNativeDriver: true });
    transition.start();
    return () => transition.stop();
  }, [visible, anim, reducedMotion]);

  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [0, -total] });
  const opacity = anim.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });

  return (
    <Animated.View
      pointerEvents={visible ? 'auto' : 'none'}
      accessibilityElementsHidden={!visible}
      importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
      style={[
        styles.header,
        {
          backgroundColor: activeTab === 'profile' ? palette.background : palette.surface,
          borderBottomWidth: activeTab === 'profile' ? 0 : StyleSheet.hairlineWidth,
          borderBottomColor: palette.borderSoft,
          paddingTop: insets.top,
          height: total,
          opacity,
          transform: [{ translateY }],
        },
      ]}
    >
      <View style={styles.row}>
        <View style={styles.left}>
          {showBookDetails ? (
            <>
              <Pressable
                onPress={onBackFromDetails}
                accessibilityLabel="Back to Library"
                accessibilityRole="button"
                style={styles.backBtn}
              >
                <Icon name="arrow_back" size={24} color={palette.onSurface} />
              </Pressable>
            </>
          ) : activeTab === 'reading' || activeTab === 'settings' ? (
            <Pressable
              onPress={() => onTabChange(activeTab === 'settings' ? 'profile' : 'library')}
              accessibilityLabel={activeTab === 'settings' ? 'Back to Profile' : 'Back to Library'}
              accessibilityRole="button"
              style={styles.backBtn}
            >
              <Icon name="arrow_back" size={24} color={palette.onSurface} />
            </Pressable>
          ) : null}

          {activeTab === 'profile' ? <Text accessibilityRole="header" style={[type.headlineLg, { color: palette.onSurface }]}>Profile</Text> : !showBookDetails ? (
            <Pressable onPress={() => onTabChange('library')} accessibilityRole="button" accessibilityLabel="Folio Library" style={styles.brand}>
              {/* Original bundled SVG paths, cropped to the mark without its old tile.
                  Color the pages separately so theme changes preserve the bookmark. */}
              <Svg testID="folio-header-mark" width={32} height={32} viewBox="22 20 28 31" preserveAspectRatio="none" accessible={false} style={styles.logo}>
                <Path d="M37 21.6734C37 21.6734 40.7792 20.5718 43.2593 20.1822C45.8683 19.7723 50 20.1822 50 20.1822V50.1428C50 50.1428 47.1111 50.0059 43.7407 50.1428C41.2 50.2461 37 51 37 51V21.6734Z" fill={palette.onSurface} />
                <Path d="M46 32H50V40L46 36.7273V32Z" fill="#C6532B" />
                <Path d="M35 21.6734C35 21.6734 31.2208 20.5718 28.7407 20.1822C26.1317 19.7723 22 20.1822 22 20.1822V50.1428C22 50.1428 24.8889 50.0059 28.2593 50.1428C30.8 50.2461 35 51 35 51V21.6734Z" fill={palette.onSurface} />
              </Svg>
              <View style={{ flexShrink: 1 }}>
                <Text style={[styles.brandLabel, { color: palette.muted }]}>FOLIO</Text>
                <Text style={[styles.title, { color: palette.onSurface }]} numberOfLines={1}>
                  {TITLES[activeTab]}
                </Text>
              </View>
            </Pressable>
          ) : null}
        </View>

        <View style={styles.right}>
          {showBookDetails && <Pressable accessibilityRole="button" accessibilityLabel="Book actions" accessibilityState={{ expanded: bookActionsOpen }}
            onPress={onToggleBookActions} style={styles.iconBtn}><Icon name="more_horiz" size={24} color={palette.onSurface} /></Pressable>}
          {!showBookDetails && activeTab === 'library' && communityEntry}
          {!showBookDetails && activeTab === 'profile' && <Pressable onPress={() => onTabChange('settings')} accessibilityRole="button" accessibilityLabel="Settings" style={styles.iconBtn}><Icon name="tune" size={22} color={palette.onSurface} /></Pressable>}
          {!showBookDetails && (activeTab === 'library' || activeTab === 'notebook') && (
            <Pressable onPress={onOpenSearch} accessibilityRole="button" accessibilityLabel={activeTab === 'library' ? 'Search Library' : 'Search Archive'} style={styles.iconBtn}>
              <Icon name="search" size={22} color={palette.muted} />
            </Pressable>
          )}

          {!showBookDetails && activeTab !== 'profile' ? (
            <Pressable onPress={onOpenProfile} accessibilityRole="button" accessibilityLabel={activeTab === 'settings' ? 'Account and backup' : 'Reader Profile'} style={styles.iconBtn}>
              {userAvatar ? (
                <Image source={{ uri: userAvatar }} style={[styles.avatar, { borderColor: palette.border }]} />
              ) : (
                <Icon name="account_circle" size={32} color={palette.muted} />
              )}
            </Pressable>
          ) : null}
        </View>
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  header: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 40,
    backgroundColor: 'rgba(253,249,242,0.94)',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSoft,
  },
  row: {
    height: HEADER_HEIGHT,
    width: '100%',
    maxWidth: 768,
    alignSelf: 'center',
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  left: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, gap: 8 },
  backBtn: {
    width: 48,
    height: 48,
    marginLeft: -8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1, minHeight: 48 },
  logo: { height: 32, width: 32, backgroundColor: 'transparent' },
  brandLabel: { ...type.labelSm, color: colors.muted, lineHeight: 12, letterSpacing: 1.2 },
  title: { ...type.headlineSm, color: colors.onSurface, lineHeight: 24, marginTop: 2 },
  right: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  iconBtn: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  avatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(137,52,20,0.2)',
  },
});

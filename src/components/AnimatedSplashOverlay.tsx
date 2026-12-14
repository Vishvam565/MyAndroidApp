import { Image } from "expo-image";
import React, { useCallback, useEffect, useRef } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { useAppPalette } from "@/constants/palette";

const INTRO_DURATION_MS = 900;

interface FloatingParticleProps {
  progress: SharedValue<number>;
  left: number;
  top: number;
  size: number;
  phase: number;
  dark: boolean;
}

function FloatingParticle({
  progress,
  left,
  top,
  size,
  phase,
  dark,
}: FloatingParticleProps) {
  const floatStyle = useAnimatedStyle(() => {
    const angle = progress.value * Math.PI * 4 + phase;
    return {
      opacity: interpolate(
        progress.value,
        [0, 0.2, 0.82, 1],
        [0, 0.68, 0.55, 0],
      ),
      transform: [
        { translateX: Math.cos(angle) * 9 },
        { translateY: Math.sin(angle) * 14 },
        { rotate: `${Math.sin(angle) * 10}deg` },
      ],
    };
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.particle,
        {
          left,
          top,
          width: size,
          height: size,
          borderRadius: size * 0.34,
          backgroundColor: dark
            ? "rgba(120, 151, 255, 0.16)"
            : "rgba(255, 255, 255, 0.72)",
          borderColor: dark
            ? "rgba(179, 190, 255, 0.28)"
            : "rgba(255, 255, 255, 0.94)",
        },
        floatStyle,
      ]}
    />
  );
}

export function AnimatedSplashOverlay({
  onFinished,
}: {
  onFinished: () => void;
}) {
  const palette = useAppPalette();
  const { width, height } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(0);
  const mountedRef = useRef(true);
  const finishedRef = useRef(false);
  const dark = palette.mode === "dark";
  const logoSize = Math.max(220, Math.min(width - 40, height * 0.43, 360));

  const completeIntro = useCallback(() => {
    if (!mountedRef.current || finishedRef.current) return;
    finishedRef.current = true;
    onFinished();
  }, [onFinished]);

  useEffect(() => {
    mountedRef.current = true;
    if (reduceMotion) {
      completeIntro();
      return () => {
        mountedRef.current = false;
      };
    }

    progress.value = 0;
    progress.value = withTiming(
      1,
      { duration: INTRO_DURATION_MS, easing: Easing.linear },
      (finished) => {
        if (finished) {
          scheduleOnRN(completeIntro);
        }
      },
    );

    return () => {
      mountedRef.current = false;
      cancelAnimation(progress);
    };
  }, [completeIntro, progress, reduceMotion]);

  const backgroundStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.16, 0.78, 1], [0, 1, 1, 0]),
  }));

  const logoStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      progress.value,
      [0, 0.16, 0.75, 0.91, 1],
      [0, 0, 1, 1, 0],
    ),
    transform: [
      {
        scale: interpolate(
          progress.value,
          [0, 0.38, 0.77, 1],
          [0.84, 1, 1, 0.98],
        ),
      },
      {
        rotate: `${interpolate(progress.value, [0.16, 0.43, 0.77], [5, 0, 0])}deg`,
      },
      {
        translateY: interpolate(progress.value, [0.35, 0.65, 1], [8, -2, -8]),
      },
    ],
  }));

  const taglineStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      progress.value,
      [0, 0.44, 0.58, 0.82, 1],
      [0, 0, 1, 1, 0],
    ),
    transform: [
      {
        translateY: interpolate(progress.value, [0.42, 0.58, 0.82], [8, 0, 0]),
      },
    ],
  }));

  const sweepStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      progress.value,
      [0.42, 0.49, 0.58, 0.67],
      [0, 0.28, 0.2, 0],
    ),
    transform: [
      {
        translateX: interpolate(
          progress.value,
          [0.42, 0.67],
          [-logoSize, logoSize],
        ),
      },
    ],
  }));

  return (
    <Animated.View
      accessible
      accessibilityLabel="AttendanceOS. Your Attendance. Your Control."
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        styles.overlay,
        { backgroundColor: dark ? "#0A1020" : "#F6F8FF" },
        backgroundStyle,
      ]}
    >
      <View
        pointerEvents="none"
        style={[
          styles.ambientLight,
          styles.blueLight,
          {
            backgroundColor: dark
              ? "rgba(25, 103, 255, 0.19)"
              : "rgba(58, 132, 255, 0.12)",
          },
        ]}
      />
      <View
        pointerEvents="none"
        style={[
          styles.ambientLight,
          styles.violetLight,
          {
            backgroundColor: dark
              ? "rgba(128, 74, 255, 0.17)"
              : "rgba(151, 103, 255, 0.12)",
          },
        ]}
      />

      <FloatingParticle
        progress={progress}
        left={width * 0.16}
        top={height * 0.24}
        size={18}
        phase={0.4}
        dark={dark}
      />
      <FloatingParticle
        progress={progress}
        left={width * 0.78}
        top={height * 0.29}
        size={13}
        phase={1.7}
        dark={dark}
      />
      <FloatingParticle
        progress={progress}
        left={width * 0.2}
        top={height * 0.72}
        size={11}
        phase={2.8}
        dark={dark}
      />
      <FloatingParticle
        progress={progress}
        left={width * 0.81}
        top={height * 0.69}
        size={20}
        phase={4.1}
        dark={dark}
      />

      <View style={styles.content}>
        <Animated.View
          style={[
            styles.logoFrame,
            { width: logoSize, height: logoSize },
            logoStyle,
          ]}
        >
          <Image
            source={require("@/assets/branding/attendanceos-logo.png")}
            contentFit="contain"
            transition={0}
            style={StyleSheet.absoluteFill}
            accessibilityLabel="AttendanceOS education app logo"
          />
          <Animated.View
            pointerEvents="none"
            style={[styles.lightSweep, { height: logoSize * 0.88 }, sweepStyle]}
          />
        </Animated.View>

        <Animated.Text
          accessibilityElementsHidden
          style={[
            styles.tagline,
            { color: dark ? "#EAF0FF" : "#13223A" },
            taglineStyle,
          ]}
        >
          Your Attendance. Your Control.
        </Animated.Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    zIndex: 1000,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  ambientLight: {
    position: "absolute",
    width: 310,
    height: 310,
    borderRadius: 155,
  },
  blueLight: {
    top: "7%",
    left: "-27%",
  },
  violetLight: {
    right: "-30%",
    bottom: "5%",
  },
  particle: {
    position: "absolute",
    borderWidth: 1,
    shadowColor: "#6987FF",
    shadowOpacity: 0.2,
    shadowRadius: 12,
    elevation: 2,
  },
  content: {
    alignItems: "center",
    justifyContent: "center",
  },
  logoFrame: {
    overflow: "hidden",
  },
  lightSweep: {
    position: "absolute",
    top: "6%",
    left: 0,
    width: 34,
    backgroundColor: "rgba(255, 255, 255, 0.82)",
    transform: [{ rotate: "22deg" }],
  },
  tagline: {
    marginTop: -3,
    fontSize: 15,
    lineHeight: 22,
    fontWeight: "700",
    letterSpacing: 0.45,
  },
});

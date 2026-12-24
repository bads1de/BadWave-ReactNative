import React, { memo } from "react";
import { StyleSheet, Text, View } from "react-native";
import Toast, { BaseToastProps } from "react-native-toast-message";
import { LinearGradient } from "expo-linear-gradient";
import { AlertCircle, CheckCircle2, Info } from "lucide-react-native";
import { COLORS, GRADIENTS } from "@/constants/theme";

const ToastConfig = {
  success: (props: BaseToastProps) => (
    <View style={[styles.container, { backgroundColor: "rgba(0,0,0,0.6)" }]}>
      <LinearGradient
        colors={GRADIENTS.success}
        style={styles.gradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
      >
        <CheckCircle2 size={24} color={COLORS.text} />
        <View style={styles.textContainer}>
          <Text style={styles.text}>{props.text1}</Text>
          {props.text2 ? <Text style={styles.subText}>{props.text2}</Text> : null}
        </View>
      </LinearGradient>
    </View>
  ),

  error: (props: BaseToastProps) => (
    <View style={[styles.container, { backgroundColor: "rgba(0,0,0,0.6)" }]}>
      <LinearGradient
        colors={GRADIENTS.error}
        style={styles.gradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
      >
        <AlertCircle size={24} color={COLORS.text} />
        <View style={styles.textContainer}>
          <Text style={styles.text}>{props.text1}</Text>
          {props.text2 ? <Text style={styles.subText}>{props.text2}</Text> : null}
        </View>
      </LinearGradient>
    </View>
  ),

  info: (props: BaseToastProps) => (
    <View
      style={[styles.container, { backgroundColor: "rgba(76,29,149,0.3)" }]}
    >
      <LinearGradient
        colors={["#4c1d95", "#6d28d9"]}
        style={styles.gradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
      >
        <Info size={24} color={COLORS.text} />
        <View style={styles.textContainer}>
          <Text style={styles.text}>{props.text1}</Text>
          {props.text2 ? <Text style={styles.subText}>{props.text2}</Text> : null}
        </View>
      </LinearGradient>
    </View>
  ),
};

const styles = StyleSheet.create({
  container: {
    borderRadius: 12,
    overflow: "hidden",
    marginHorizontal: 20,
    marginBottom: 40,
    shadowColor: "#4c1d95",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8,
    shadowRadius: 10,
    elevation: 8,
    borderWidth: 1,
    borderColor: "rgba(76,29,149,0.5)",
  },
  gradient: {
    padding: 16,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  textContainer: {
    flex: 1,
    gap: 2,
  },
  text: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: "600",
  },
  subText: {
    color: COLORS.text,
    fontSize: 12,
    opacity: 0.9,
  },
});

// メモ化してエクスポート
export const ToastComponent = memo(() => (
  <Toast
    config={ToastConfig}
    position="top"
    autoHide={true}
    visibilityTime={3000}
    bottomOffset={80}
  />
));

ToastComponent.displayName = "ToastComponent";

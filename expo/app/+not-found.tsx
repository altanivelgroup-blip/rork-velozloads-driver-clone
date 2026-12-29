import { useLanguage } from '@/providers/language';
// template
import { Link, Stack } from "expo-router";
import { StyleSheet, View } from "react-native";
import { AppearanceText as Text } from '@/components/AppearanceText';

export default function NotFoundScreen() {
  const { t } = useLanguage();
  return (
    <>
      <Stack.Screen options={{ title: "Oops!" }} />
      <View style={styles.container}>
        <Text style={styles.title}>{t("This screen doesn't exist.")}</Text>

        <Link href="/" style={styles.link}>
          <Text style={styles.linkText}>{t("Go to home screen!")}</Text>
        </Link>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },
  title: {
    fontSize: 20,
    fontWeight: "bold",
  },
  link: {
    marginTop: 15,
    paddingVertical: 15,
  },
  linkText: {
    fontSize: 14,
    color: "#2e78b7",
  },
});

import type { Inspiration } from "../../state/engine";

/** One of X's Country or Language rows: the value its timelineId carries and the label X draws. */
interface Row {
  readonly id: string;
  readonly label: string;
  readonly flag?: string;
}

/** X's sheet on Inspiration, in X's order (read from x.com, 2026-12-23). "" is X's "All" row. */
const AUDIENCE = {
  country: [
    { id: "", label: "All Countries" },
    { id: "USA", label: "United States", flag: "🇺🇸" },
    { id: "CAN", label: "Canada", flag: "🇨🇦" },
    { id: "GBR", label: "United Kingdom", flag: "🇬🇧" },
    { id: "AUS", label: "Australia", flag: "🇦🇺" },
    { id: "DEU", label: "Germany", flag: "🇩🇪" },
    { id: "FRA", label: "France", flag: "🇫🇷" },
    { id: "JPN", label: "Japan", flag: "🇯🇵" },
    { id: "BRA", label: "Brazil", flag: "🇧🇷" },
    { id: "IND", label: "India", flag: "🇮🇳" },
    { id: "MEX", label: "Mexico", flag: "🇲🇽" },
    { id: "ESP", label: "Spain", flag: "🇪🇸" },
    { id: "ITA", label: "Italy", flag: "🇮🇹" },
    { id: "KOR", label: "South Korea", flag: "🇰🇷" },
    { id: "NLD", label: "Netherlands", flag: "🇳🇱" },
    { id: "ARG", label: "Argentina", flag: "🇦🇷" },
    { id: "POL", label: "Poland", flag: "🇵🇱" },
    { id: "TUR", label: "Türkiye", flag: "🇹🇷" },
    { id: "IDN", label: "Indonesia", flag: "🇮🇩" },
    { id: "SAU", label: "Saudi Arabia", flag: "🇸🇦" },
    { id: "ZAF", label: "South Africa", flag: "🇿🇦" },
    { id: "NGA", label: "Nigeria", flag: "🇳🇬" },
    { id: "PHL", label: "Philippines", flag: "🇵🇭" },
    { id: "THA", label: "Thailand", flag: "🇹🇭" },
    { id: "VNM", label: "Vietnam", flag: "🇻🇳" },
    { id: "EGY", label: "Egypt", flag: "🇪🇬" },
    { id: "PAK", label: "Pakistan", flag: "🇵🇰" },
    { id: "MYS", label: "Malaysia", flag: "🇲🇾" },
    { id: "SGP", label: "Singapore", flag: "🇸🇬" },
    { id: "ARE", label: "United Arab Emirates", flag: "🇦🇪" },
    { id: "COL", label: "Colombia", flag: "🇨🇴" },
    { id: "CHL", label: "Chile", flag: "🇨🇱" },
    { id: "SWE", label: "Sweden", flag: "🇸🇪" },
    { id: "NOR", label: "Norway", flag: "🇳🇴" },
    { id: "DNK", label: "Denmark", flag: "🇩🇰" },
    { id: "FIN", label: "Finland", flag: "🇫🇮" },
    { id: "BEL", label: "Belgium", flag: "🇧🇪" },
    { id: "AUT", label: "Austria", flag: "🇦🇹" },
    { id: "CHE", label: "Switzerland", flag: "🇨🇭" },
    { id: "PRT", label: "Portugal", flag: "🇵🇹" },
    { id: "GRC", label: "Greece", flag: "🇬🇷" },
    { id: "IRL", label: "Ireland", flag: "🇮🇪" },
    { id: "NZL", label: "New Zealand", flag: "🇳🇿" },
    { id: "ISR", label: "Israel", flag: "🇮🇱" },
    { id: "RUS", label: "Russia", flag: "🇷🇺" },
    { id: "UKR", label: "Ukraine", flag: "🇺🇦" },
    { id: "CZE", label: "Czech Republic", flag: "🇨🇿" },
    { id: "ROU", label: "Romania", flag: "🇷🇴" },
    { id: "HUN", label: "Hungary", flag: "🇭🇺" },
  ],
  language: [
    { id: "", label: "All Languages" },
    { id: "en", label: "English" },
    { id: "es", label: "Spanish" },
    { id: "fr", label: "French" },
    { id: "de", label: "German" },
    { id: "ja", label: "Japanese" },
    { id: "pt", label: "Portuguese" },
    { id: "it", label: "Italian" },
    { id: "ko", label: "Korean" },
    { id: "ar", label: "Arabic" },
    { id: "hi", label: "Hindi" },
    { id: "tr", label: "Turkish" },
    { id: "ru", label: "Russian" },
    { id: "nl", label: "Dutch" },
    { id: "pl", label: "Polish" },
    { id: "id", label: "Indonesian" },
    { id: "th", label: "Thai" },
    { id: "vi", label: "Vietnamese" },
    { id: "zh", label: "Chinese" },
    { id: "sv", label: "Swedish" },
    { id: "el", label: "Greek" },
    { id: "cs", label: "Czech" },
    { id: "ro", label: "Romanian" },
    { id: "hu", label: "Hungarian" },
    { id: "uk", label: "Ukrainian" },
    { id: "he", label: "Hebrew" },
    { id: "fa", label: "Persian" },
    { id: "ur", label: "Urdu" },
    { id: "ta", label: "Tamil" },
    { id: "bn", label: "Bengali" },
    { id: "fil", label: "Filipino" },
  ],
} as const satisfies Record<string, ReadonlyArray<Row>>;
export type AudienceKind = keyof typeof AUDIENCE;

/** The rows of one kind, as one type to search and draw. */
export const audienceRows = (kind: AudienceKind): ReadonlyArray<Row> => AUDIENCE[kind];

/** What X's pill reads: "💬 EN", "🇩🇪 DEU" or "🌎 All". X keeps a country or a language, never both. */
export const audienceLabel = ({ country, language }: Pick<Inspiration, "country" | "language">) =>
  country !== ""
    ? `${audienceRows("country").find((c) => c.id === country)?.flag ?? "🌎"} ${country}`
    : language !== ""
      ? `💬 ${language.toUpperCase()}`
      : "🌎 All";

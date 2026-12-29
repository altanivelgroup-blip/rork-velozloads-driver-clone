/** Home-state geography only. Approval and public counts remain server controlled. */
export const US_HOME_STATES = [
  {
    "code": "AL",
    "name": "Alabama",
    "region": "south"
  },
  {
    "code": "AK",
    "name": "Alaska",
    "region": "west"
  },
  {
    "code": "AZ",
    "name": "Arizona",
    "region": "west"
  },
  {
    "code": "AR",
    "name": "Arkansas",
    "region": "south"
  },
  {
    "code": "CA",
    "name": "California",
    "region": "west"
  },
  {
    "code": "CO",
    "name": "Colorado",
    "region": "west"
  },
  {
    "code": "CT",
    "name": "Connecticut",
    "region": "northeast"
  },
  {
    "code": "DE",
    "name": "Delaware",
    "region": "south"
  },
  {
    "code": "DC",
    "name": "District of Columbia",
    "region": "south"
  },
  {
    "code": "FL",
    "name": "Florida",
    "region": "south"
  },
  {
    "code": "GA",
    "name": "Georgia",
    "region": "south"
  },
  {
    "code": "HI",
    "name": "Hawaii",
    "region": "west"
  },
  {
    "code": "ID",
    "name": "Idaho",
    "region": "west"
  },
  {
    "code": "IL",
    "name": "Illinois",
    "region": "midwest"
  },
  {
    "code": "IN",
    "name": "Indiana",
    "region": "midwest"
  },
  {
    "code": "IA",
    "name": "Iowa",
    "region": "midwest"
  },
  {
    "code": "KS",
    "name": "Kansas",
    "region": "midwest"
  },
  {
    "code": "KY",
    "name": "Kentucky",
    "region": "south"
  },
  {
    "code": "LA",
    "name": "Louisiana",
    "region": "south"
  },
  {
    "code": "ME",
    "name": "Maine",
    "region": "northeast"
  },
  {
    "code": "MD",
    "name": "Maryland",
    "region": "south"
  },
  {
    "code": "MA",
    "name": "Massachusetts",
    "region": "northeast"
  },
  {
    "code": "MI",
    "name": "Michigan",
    "region": "midwest"
  },
  {
    "code": "MN",
    "name": "Minnesota",
    "region": "midwest"
  },
  {
    "code": "MS",
    "name": "Mississippi",
    "region": "south"
  },
  {
    "code": "MO",
    "name": "Missouri",
    "region": "midwest"
  },
  {
    "code": "MT",
    "name": "Montana",
    "region": "west"
  },
  {
    "code": "NE",
    "name": "Nebraska",
    "region": "midwest"
  },
  {
    "code": "NV",
    "name": "Nevada",
    "region": "west"
  },
  {
    "code": "NH",
    "name": "New Hampshire",
    "region": "northeast"
  },
  {
    "code": "NJ",
    "name": "New Jersey",
    "region": "northeast"
  },
  {
    "code": "NM",
    "name": "New Mexico",
    "region": "west"
  },
  {
    "code": "NY",
    "name": "New York",
    "region": "northeast"
  },
  {
    "code": "NC",
    "name": "North Carolina",
    "region": "south"
  },
  {
    "code": "ND",
    "name": "North Dakota",
    "region": "midwest"
  },
  {
    "code": "OH",
    "name": "Ohio",
    "region": "midwest"
  },
  {
    "code": "OK",
    "name": "Oklahoma",
    "region": "south"
  },
  {
    "code": "OR",
    "name": "Oregon",
    "region": "west"
  },
  {
    "code": "PA",
    "name": "Pennsylvania",
    "region": "northeast"
  },
  {
    "code": "RI",
    "name": "Rhode Island",
    "region": "northeast"
  },
  {
    "code": "SC",
    "name": "South Carolina",
    "region": "south"
  },
  {
    "code": "SD",
    "name": "South Dakota",
    "region": "midwest"
  },
  {
    "code": "TN",
    "name": "Tennessee",
    "region": "south"
  },
  {
    "code": "TX",
    "name": "Texas",
    "region": "south"
  },
  {
    "code": "UT",
    "name": "Utah",
    "region": "west"
  },
  {
    "code": "VT",
    "name": "Vermont",
    "region": "northeast"
  },
  {
    "code": "VA",
    "name": "Virginia",
    "region": "south"
  },
  {
    "code": "WA",
    "name": "Washington",
    "region": "west"
  },
  {
    "code": "WV",
    "name": "West Virginia",
    "region": "south"
  },
  {
    "code": "WI",
    "name": "Wisconsin",
    "region": "midwest"
  },
  {
    "code": "WY",
    "name": "Wyoming",
    "region": "west"
  }
] as const;
export type HomeStateCode = (typeof US_HOME_STATES)[number]['code'];
export type HomeRegion = (typeof US_HOME_STATES)[number]['region'];
export function normalizeHomeState(value: unknown): HomeStateCode | null {
  if (typeof value !== 'string') return null;
  const code = value.trim().toUpperCase();
  return US_HOME_STATES.find((state) => state.code === code)?.code ?? null;
}
export function regionForHomeState(value: unknown): HomeRegion | null {
  const code = normalizeHomeState(value);
  return US_HOME_STATES.find((state) => state.code === code)?.region ?? null;
}

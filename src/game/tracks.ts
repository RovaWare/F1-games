import * as THREE from "three";

export type TreeKind = "broadleaf" | "palm" | "pine" | "cactus" | "none";

export interface TrackTheme {
  skyTop: number;
  skyHorizon: number;
  fog: number;
  fogNear: number;
  fogFar: number;
  sunColor: number;
  sunIntensity: number;
  sunDir: [number, number, number];
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  envIntensity: number;
  exposure: number;
  night: boolean;
  ground: number;
  ground2: number;
  rock: number;
  beach: number | null;
  snowLine: number;
  hillAmp: number;
  hillScale: number;
  sea: { dir: [number, number]; offset: number; color: number } | null;
  runoff: number;
  offroadMu: number;
  offroadDrag: number;
  wall: number;
  stripe: number;
  trees: TreeKind;
  treeCount: number;
  city: boolean;
  clouds: boolean;
  peaks: boolean;
  boats: boolean;
}

export interface TrackDef {
  id: string;
  name: string;
  tag: string;
  country: string;
  description: string;
  difficulty: "Easy" | "Medium" | "Hard" | "Expert";
  accent: string;
  scale: number;
  elevation: number;
  elevSeed: number;
  realLaps: number; // laps in the actual Grand Prix
  realCorners: number;
  points: [number, number][];
  theme: TrackTheme;
}

/**
 * Circuit layouts converted from the real-world F1 circuit GeoJSON
 * (bacinger/f1-circuits, MIT) projected to metres, so lap lengths,
 * shapes and corner sequences are the genuine ones.
 */

const SILVERSTONE: [number, number][] = [
  [341.1, -752.9], [367.6, -700.9], [388.5, -623.0], [409.3, -519.8], [417.3, -411.7],
  [420.5, -318.7], [437.6, -240.8], [461.8, -194.8], [463.5, -145.7], [447.5, -102.6],
  [431.4, -59.6], [433.7, -5.8], [458.6, 35.3], [482.0, 74.8], [481.4, 117.8],
  [452.7, 154.3], [403.8, 184.7], [349.8, 233.2], [309.9, 305.1], [265.8, 386.2],
  [219.0, 471.8], [172.1, 557.5], [125.2, 643.2], [78.4, 728.9], [29.2, 807.5],
  [-18.6, 878.6], [-62.6, 913.5], [-106.9, 916.5], [-147.4, 900.4], [-176.5, 861.3],
  [-206.1, 802.1], [-259.5, 729.0], [-305.7, 680.6], [-329.5, 653.1], [-351.5, 627.0],
  [-373.4, 601.0], [-394.9, 583.9], [-413.1, 589.9], [-426.8, 602.3], [-440.6, 614.6],
  [-460.5, 618.5], [-482.6, 604.3], [-512.9, 568.9], [-536.9, 512.3], [-541.3, 472.6],
  [-518.7, 435.2], [-481.5, 387.0], [-444.3, 338.8], [-407.1, 290.7], [-370.0, 242.5],
  [-332.8, 194.3], [-295.2, 145.6], [-245.6, 82.4], [-200.5, 55.4], [-142.6, 57.5],
  [-67.1, 68.3], [5.8, 61.8], [59.4, 28.4], [107.9, -10.0], [156.5, -48.3],
  [195.0, -75.1], [217.5, -74.7], [231.6, -58.0], [238.6, -33.5], [245.7, -9.1],
  [252.7, 15.4], [262.7, 37.2], [281.6, 45.3], [299.2, 37.9], [313.1, 13.1],
  [330.3, -36.4], [340.6, -102.5], [329.1, -142.7], [299.2, -171.4], [268.4, -199.3],
  [237.6, -227.3], [206.8, -255.2], [175.9, -283.2], [145.1, -311.1], [114.3, -339.1],
  [83.5, -367.0], [52.7, -395.0], [21.8, -422.9], [-9.0, -450.9], [-39.8, -478.8],
  [-70.6, -506.8], [-101.5, -534.7], [-132.3, -562.7], [-173.1, -587.2], [-212.2, -587.6],
  [-239.7, -572.8], [-251.8, -542.5], [-255.6, -511.6], [-259.3, -480.6], [-274.2, -450.2],
  [-302.6, -438.0], [-332.0, -441.8], [-355.3, -462.0], [-364.4, -491.7], [-350.9, -531.2],
  [-324.9, -582.5], [-298.6, -634.3], [-254.3, -689.8], [-194.4, -733.3], [-115.0, -753.1],
  [-23.7, -761.8], [68.5, -770.2], [148.5, -777.2], [228.5, -784.1], [297.8, -781.3]
];

const SINGAPORE: [number, number][] = [
  [682.7, -115.4], [693.0, -37.4], [703.3, 40.7], [712.4, 113.2], [700.7, 158.8],
  [684.9, 182.8], [669.0, 206.8], [647.5, 220.9], [611.9, 219.2], [562.5, 216.5],
  [507.4, 211.9], [446.6, 205.5], [388.5, 197.5], [360.2, 172.7], [355.0, 146.3],
  [352.1, 126.3], [328.7, 124.4], [294.7, 123.0], [243.8, 120.2], [173.5, 116.3],
  [68.0, 110.7], [-37.5, 105.2], [-134.0, 92.5], [-205.0, 40.1], [-266.2, -13.2],
  [-301.7, -43.3], [-330.3, -50.9], [-352.1, -32.3], [-365.9, 9.5], [-380.0, 67.9],
  [-389.1, 115.1], [-398.2, 162.2], [-406.4, 204.4], [-413.8, 241.7], [-421.1, 279.0],
  [-428.5, 316.4], [-435.9, 353.7], [-443.2, 391.0], [-450.6, 428.4], [-463.3, 451.6],
  [-480.9, 455.2], [-498.2, 441.7], [-513.2, 420.2], [-546.5, 381.4], [-591.0, 344.0],
  [-622.5, 300.7], [-624.6, 266.1], [-618.0, 250.5], [-628.5, 239.2], [-646.6, 233.1],
  [-674.4, 216.8], [-710.9, 184.6], [-715.9, 143.0], [-682.1, 84.2], [-644.4, 17.2],
  [-610.3, -43.6], [-577.8, -101.5], [-545.4, -159.4], [-508.8, -207.1], [-472.9, -202.0],
  [-446.7, -183.5], [-432.5, -168.6], [-418.2, -153.8], [-404.0, -139.0], [-389.8, -124.2],
  [-375.6, -109.4], [-361.4, -94.6], [-345.6, -85.6], [-334.7, -99.0], [-324.9, -118.1],
  [-315.1, -137.1], [-305.3, -156.2], [-294.4, -176.2], [-281.3, -198.3], [-268.1, -220.4],
  [-255.0, -242.5], [-239.4, -264.6], [-214.9, -258.9], [-180.6, -239.1], [-142.0, -216.9],
  [-103.3, -194.7], [-64.6, -172.5], [-26.0, -150.2], [12.7, -128.0], [52.8, -105.5],
  [127.4, -84.8], [188.8, -81.2], [250.2, -77.6], [311.6, -74.0], [373.0, -70.4],
  [434.3, -66.8], [494.7, -65.6], [532.7, -85.3], [544.8, -127.5], [537.9, -183.6],
  [515.8, -258.5], [485.9, -336.2], [485.0, -397.2], [492.5, -440.7], [508.3, -463.1],
  [529.2, -463.9], [546.6, -444.5], [585.5, -416.5], [617.4, -412.3], [642.6, -407.4],
  [652.3, -379.8], [655.5, -341.0], [658.7, -302.1], [662.5, -260.5], [672.6, -188.0]
];

const BAHRAIN: [number, number][] = [
  [-358.1, 50.3], [-356.2, -18.7], [-354.2, -87.7], [-352.3, -156.7], [-350.4, -225.7],
  [-348.6, -288.5], [-347.5, -313.8], [-346.5, -339.1], [-345.5, -364.3], [-344.5, -389.6],
  [-343.4, -414.9], [-342.4, -440.2], [-341.4, -465.5], [-340.4, -490.8], [-336.1, -513.0],
  [-320.1, -513.9], [-305.0, -502.7], [-287.9, -485.5], [-270.7, -468.3], [-243.4, -458.1],
  [-206.9, -468.6], [-171.0, -480.2], [-119.5, -484.3], [-73.0, -475.4], [-26.6, -466.4],
  [19.9, -457.5], [66.3, -448.6], [112.7, -439.6], [159.2, -430.7], [205.6, -421.8],
  [252.1, -412.8], [298.5, -403.9], [344.9, -395.0], [391.4, -386.0], [422.1, -372.4],
  [425.3, -347.0], [406.5, -317.0], [344.4, -269.5], [277.2, -208.8], [235.4, -152.1],
  [213.8, -107.8], [175.2, -89.1], [124.2, -95.7], [75.7, -91.6], [41.0, -59.5],
  [15.7, -27.6], [-9.6, 4.3], [-34.9, 36.1], [-60.2, 68.0], [-83.1, 83.9],
  [-101.7, 74.9], [-104.4, 48.6], [-98.6, 5.2], [-90.0, -45.8], [-81.4, -96.7],
  [-71.5, -157.9], [-59.9, -234.0], [-70.0, -291.7], [-87.9, -309.9], [-105.4, -324.8],
  [-122.4, -338.8], [-136.2, -335.8], [-140.4, -317.6], [-143.0, -298.0], [-145.7, -278.5],
  [-148.3, -258.9], [-151.0, -239.4], [-153.6, -219.8], [-156.1, -196.9], [-158.0, -162.3],
  [-159.9, -127.6], [-165.8, -19.1], [-171.3, 105.0], [-175.3, 211.1], [-178.2, 279.5],
  [-179.9, 344.8], [-161.5, 379.8], [-124.3, 387.4], [-69.4, 373.7], [-14.1, 330.9],
  [17.9, 263.7], [51.5, 200.8], [104.9, 166.8], [168.9, 164.8], [233.7, 193.5],
  [295.8, 225.4], [330.3, 263.5], [334.8, 293.6], [309.0, 321.0], [262.2, 349.3],
  [213.2, 376.6], [164.1, 403.9], [115.1, 431.2], [66.1, 458.5], [17.0, 485.7],
  [-32.0, 513.0], [-81.1, 540.3], [-130.1, 567.6], [-179.2, 594.9], [-228.2, 622.2],
  [-277.2, 649.4], [-322.8, 674.6], [-351.7, 673.8], [-365.4, 648.4], [-377.9, 622.1],
  [-384.2, 589.2], [-382.1, 501.2], [-379.1, 408.3], [-376.1, 315.5], [-367.3, 184.0]
];

const SUZUKA: [number, number][] = [
  [681.8, 136.9], [747.1, 214.9], [810.2, 290.6], [860.6, 351.9], [911.0, 413.3],
  [957.6, 472.4], [968.4, 519.8], [959.0, 560.4], [945.2, 596.6], [919.6, 618.1],
  [888.7, 621.5], [856.6, 604.9], [833.6, 571.7], [813.5, 541.0], [793.3, 510.3],
  [773.2, 479.6], [752.3, 449.2], [715.7, 431.8], [678.2, 429.7], [638.9, 422.9],
  [612.2, 397.6], [600.2, 358.7], [589.6, 318.5], [569.4, 280.1], [532.9, 256.9],
  [485.9, 252.6], [439.4, 247.8], [404.5, 223.8], [387.0, 188.2], [387.7, 145.6],
  [403.7, 102.1], [416.3, 59.5], [408.7, 20.8], [378.4, -10.2], [327.5, -36.2],
  [258.6, -53.6], [198.7, -49.0], [139.6, -21.9], [82.6, 28.4], [57.6, 58.6],
  [32.5, 88.8], [7.4, 118.9], [-18.6, 146.0], [-45.1, 149.8], [-69.1, 151.9],
  [-93.2, 154.1], [-117.2, 156.2], [-141.2, 158.4], [-164.6, 160.1], [-181.4, 151.2],
  [-187.8, 127.0], [-195.9, 93.6], [-204.1, 60.2], [-214.5, 4.8], [-225.8, -60.3],
  [-237.6, -127.3], [-233.8, -186.7], [-217.2, -226.0], [-206.0, -251.4], [-199.5, -273.6],
  [-207.4, -285.7], [-220.1, -291.0], [-235.8, -285.0], [-250.5, -262.5], [-267.2, -234.0],
  [-289.7, -197.0], [-328.1, -142.6], [-377.3, -105.1], [-440.0, -89.1], [-511.4, -88.2],
  [-590.9, -108.5], [-665.8, -141.9], [-724.6, -190.4], [-769.4, -255.0], [-796.9, -327.6],
  [-822.9, -385.5], [-854.3, -413.9], [-895.9, -418.9], [-947.4, -409.5], [-982.5, -387.6],
  [-995.1, -356.7], [-989.4, -323.2], [-960.6, -285.9], [-908.0, -240.6], [-827.8, -180.8],
  [-741.4, -131.8], [-650.2, -91.0], [-549.9, -55.2], [-445.8, -17.2], [-337.3, 17.9],
  [-247.8, 48.8], [-178.7, 74.8], [-121.8, 75.1], [-58.8, 51.2], [13.4, 4.8],
  [79.9, -57.0], [145.2, -116.3], [181.7, -142.1], [197.7, -144.9], [209.2, -135.8],
  [220.9, -125.7], [237.8, -118.3], [257.1, -128.2], [279.7, -147.1], [323.0, -164.9],
  [376.8, -161.7], [437.0, -137.5], [496.3, -86.8], [557.5, -14.0], [619.6, 61.4]
];

const AUSTRIA: [number, number][] = [
  [232.5, 370.4], [176.1, 385.3], [134.7, 396.3], [110.2, 402.9], [85.6, 409.5],
  [61.1, 416.2], [36.6, 422.8], [12.1, 429.4], [-12.4, 436.0], [-36.9, 442.7],
  [-61.4, 449.3], [-84.3, 450.4], [-97.8, 432.5], [-108.3, 412.3], [-123.4, 391.9],
  [-138.6, 371.4], [-153.8, 351.0], [-179.4, 315.3], [-214.9, 265.3], [-256.1, 200.5],
  [-297.5, 130.3], [-331.4, 59.7], [-363.9, -10.8], [-397.8, -77.8], [-441.2, -137.9],
  [-475.7, -176.5], [-501.6, -202.3], [-527.4, -228.1], [-544.9, -245.4], [-560.4, -260.9],
  [-576.0, -276.3], [-591.5, -291.8], [-601.4, -304.6], [-602.5, -315.3], [-595.1, -321.8],
  [-582.9, -324.0], [-568.6, -326.0], [-552.6, -327.9], [-536.5, -329.7], [-515.9, -331.6],
  [-468.6, -333.4], [-395.0, -331.2], [-319.3, -321.5], [-242.8, -307.5], [-166.2, -292.8],
  [-94.7, -279.8], [-42.2, -272.9], [-1.7, -269.1], [29.2, -267.8], [60.1, -266.5],
  [91.1, -265.2], [122.0, -263.9], [153.0, -262.6], [178.8, -258.5], [192.7, -247.0],
  [196.6, -232.6], [192.9, -215.9], [179.7, -195.4], [161.3, -171.8], [127.4, -141.7],
  [82.9, -121.3], [34.1, -110.3], [-12.7, -111.1], [-53.5, -117.3], [-93.8, -123.7],
  [-134.2, -130.2], [-174.5, -136.6], [-208.4, -130.5], [-232.7, -115.3], [-249.4, -93.0],
  [-257.2, -65.4], [-255.3, -34.8], [-241.2, -4.5], [-224.4, 24.8], [-207.6, 54.0],
  [-190.7, 83.3], [-173.9, 112.5], [-150.4, 134.4], [-122.4, 145.2], [-94.6, 144.8],
  [-68.2, 134.3], [-43.4, 109.9], [-18.0, 79.2], [20.7, 50.8], [67.8, 32.5],
  [128.4, 26.5], [189.9, 25.2], [251.3, 23.9], [312.7, 22.6], [368.0, 21.4],
  [418.4, 20.2], [468.8, 18.9], [519.2, 17.7], [560.6, 21.3], [587.7, 38.1],
  [605.2, 65.2], [614.2, 90.5], [621.1, 113.5], [627.9, 136.4], [634.8, 159.4],
  [641.6, 182.3], [648.4, 205.1], [648.7, 223.6], [637.4, 237.2], [619.3, 249.6],
  [586.9, 266.9], [527.4, 290.0], [454.3, 310.3], [380.4, 330.4], [306.5, 350.4]
];

export const TRACKS: TrackDef[] = [
  {
    id: "silverstone",
    name: "Silverstone Circuit",
    tag: "British Grand Prix",
    country: "Towcester, England",
    description:
      "The home of British motorsport and the first-ever Grand Prix. Copse, the Maggotts-Becketts complex, the Hangar Straight and the Stowe braking zone — a high-speed classic.",
    difficulty: "Medium",
    accent: "#e10600",
    scale: 1.0,
    elevation: 8,
    elevSeed: 11,
    realLaps: 52,
    realCorners: 18,
    points: SILVERSTONE,
    theme: {
      skyTop: 0x3a7bc8, skyHorizon: 0xc2d9ee, fog: 0xc2d9ee, fogNear: 260, fogFar: 1500,
      sunColor: 0xfff1d6, sunIntensity: 3.0, sunDir: [0.45, 0.7, 0.35],
      hemiSky: 0xcfe4ff, hemiGround: 0x54703e, hemiIntensity: 0.55, envIntensity: 0.55, exposure: 1.0,
      night: false,
      ground: 0x59853c, ground2: 0x4a7634, rock: 0x7a7468, beach: null, snowLine: Infinity,
      hillAmp: 10, hillScale: 300, sea: null,
      runoff: 0x9aa0a8, offroadMu: 0.85, offroadDrag: 0.35,
      wall: 0xdadada, stripe: 0xc8102e,
      trees: "broadleaf", treeCount: 420, city: false, clouds: true, peaks: false, boats: false,
    },
  },
  {
    id: "singapore",
    name: "Marina Bay Street Circuit",
    tag: "Singapore Grand Prix",
    country: "Marina Bay, Singapore",
    description:
      "The original F1 night race. Nineteen corners between the barriers, the Anderson Bridge, the Singapore Sling and the city lights — there is no room for mistakes.",
    difficulty: "Hard",
    accent: "#00e5ff",
    scale: 1.0,
    elevation: 3,
    elevSeed: 3,
    realLaps: 62,
    realCorners: 19,
    points: SINGAPORE,
    theme: {
      skyTop: 0x02040c, skyHorizon: 0x131c3a, fog: 0x0b1024, fogNear: 120, fogFar: 1100,
      sunColor: 0xcfe0ff, sunIntensity: 1.7, sunDir: [-0.25, 0.9, 0.3],
      hemiSky: 0x44558a, hemiGround: 0x10121c, hemiIntensity: 0.7, envIntensity: 0.35, exposure: 1.1,
      night: true,
      ground: 0x1c2230, ground2: 0x161b26, rock: 0x232a38, beach: null, snowLine: Infinity,
      hillAmp: 0, hillScale: 300, sea: { dir: [0, 1], offset: 320, color: 0x06162e },
      runoff: 0x1d3a5c, offroadMu: 0.85, offroadDrag: 0.35,
      wall: 0x30384c, stripe: 0x00e5ff,
      trees: "palm", treeCount: 70, city: true, clouds: false, peaks: false, boats: true,
    },
  },
  {
    id: "bahrain",
    name: "Bahrain International Circuit",
    tag: "Bahrain Grand Prix",
    country: "Sakhir, Bahrain",
    description:
      "Desert racing in Sakhir. Long straights into heavy braking zones, the banked Turn 4 and huge tarmac run-offs — one of the best overtaking circuits on the calendar.",
    difficulty: "Easy",
    accent: "#ffb300",
    scale: 1.0,
    elevation: 10,
    elevSeed: 7,
    realLaps: 57,
    realCorners: 15,
    points: BAHRAIN,
    theme: {
      skyTop: 0x3d7fd0, skyHorizon: 0xf6d9a8, fog: 0xf0d2a0, fogNear: 300, fogFar: 1700,
      sunColor: 0xffe2b0, sunIntensity: 3.2, sunDir: [0.55, 0.6, -0.4],
      hemiSky: 0xffe6bf, hemiGround: 0xb58a4a, hemiIntensity: 0.6, envIntensity: 0.6, exposure: 1.0,
      night: false,
      ground: 0xd8ac62, ground2: 0xc79a50, rock: 0xa9764a, beach: null, snowLine: Infinity,
      hillAmp: 12, hillScale: 340, sea: null,
      runoff: 0xcdbb94, offroadMu: 0.85, offroadDrag: 0.35,
      wall: 0xe9dfc8, stripe: 0xb01e24,
      trees: "palm", treeCount: 120, city: false, clouds: false, peaks: false, boats: false,
    },
  },
  {
    id: "suzuka",
    name: "Suzuka International Racing Course",
    tag: "Japanese Grand Prix",
    country: "Suzuka, Mie, Japan",
    description:
      "The figure-of-eight legend and a true drivers' circuit: the S Curves, the Degners, the hairpin, Spoon Curve and the mighty flat-out 130R.",
    difficulty: "Expert",
    accent: "#00a8e8",
    scale: 1.0,
    elevation: 28,
    elevSeed: 23,
    realLaps: 53,
    realCorners: 18,
    points: SUZUKA,
    theme: {
      skyTop: 0x2f6fc4, skyHorizon: 0xbcd9f2, fog: 0xbcd9f2, fogNear: 250, fogFar: 1500,
      sunColor: 0xfff1d6, sunIntensity: 3.0, sunDir: [-0.4, 0.75, 0.45],
      hemiSky: 0xd4efff, hemiGround: 0x5b8a5a, hemiIntensity: 0.55, envIntensity: 0.6, exposure: 1.0,
      night: false,
      ground: 0x4f8540, ground2: 0x417238, rock: 0x9a8f7a, beach: null, snowLine: Infinity,
      hillAmp: 30, hillScale: 280, sea: null,
      runoff: 0xcdc4a6, offroadMu: 0.5, offroadDrag: 1.0,
      wall: 0xf1f5f7, stripe: 0xd4002a,
      trees: "pine", treeCount: 400, city: false, clouds: true, peaks: false, boats: false,
    },
  },
  {
    id: "austria",
    name: "Red Bull Ring",
    tag: "Austrian Grand Prix",
    country: "Spielberg, Styria, Austria",
    description:
      "A rollercoaster in the Styrian mountains. Three huge braking zones, fast sweepers and massive elevation changes — the shortest lap on the calendar but one of the best for racing.",
    difficulty: "Medium",
    accent: "#7bd32a",
    scale: 1.0,
    elevation: 45,
    elevSeed: 5,
    realLaps: 71,
    realCorners: 10,
    points: AUSTRIA,
    theme: {
      skyTop: 0x2c66b8, skyHorizon: 0xc8d8ea, fog: 0xc8d8ea, fogNear: 220, fogFar: 1400,
      sunColor: 0xf4f1ea, sunIntensity: 2.7, sunDir: [0.35, 0.7, 0.5],
      hemiSky: 0xc6dcf5, hemiGround: 0x4a5a48, hemiIntensity: 0.6, envIntensity: 0.5, exposure: 1.0,
      night: false,
      ground: 0x4f7a45, ground2: 0x41683b, rock: 0x74726e, beach: null, snowLine: 45,
      hillAmp: 85, hillScale: 300, sea: null,
      runoff: 0xa9a08c, offroadMu: 0.55, offroadDrag: 1.0,
      wall: 0xd9dee4, stripe: 0xd4002a,
      trees: "pine", treeCount: 520, city: false, clouds: true, peaks: true, boats: false,
    },
  },
];

type P2 = [number, number];

// ---------------------------------------------------------------- helpers
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** make long segments straight by inserting collinear helper points */
function densify(pts: P2[]): P2[] {
  const out: P2[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    out.push(a);
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const d = Math.hypot(dx, dz);
    if (d > 62) {
      const ux = dx / d;
      const uz = dz / d;
      const stops: number[] = [14];
      const inner = d - 28;
      const k = Math.floor(inner / 70);
      for (let j = 1; j <= k; j++) stops.push(14 + (inner * j) / (k + 1));
      stops.push(d - 14);
      for (const s of stops) out.push([a[0] + ux * s, a[1] + uz * s]);
    }
  }
  return out;
}

function smoothClosed(arr: Float32Array, passes: number) {
  const n = arr.length;
  const tmp = new Float32Array(n);
  for (let p = 0; p < passes; p++) {
    for (let i = 0; i < n; i++) {
      tmp[i] = (arr[(i - 1 + n) % n] + 2 * arr[i] + arr[(i + 1) % n]) * 0.25;
    }
    arr.set(tmp);
  }
}

/**
 * Sampled closed circuit: centre line, frames, curvature, elevation,
 * kerb flags and a minimum-curvature racing line. Pure math (no DOM).
 */
export class TrackData {
  readonly def: TrackDef;
  n = 0;
  ds = 0;
  length = 0;
  readonly halfWidth = 7;
  readonly wallDist = 11.5;
  px!: Float32Array;
  pz!: Float32Array;
  py!: Float32Array;
  tx!: Float32Array;
  tz!: Float32Array;
  nx!: Float32Array;
  nz!: Float32Array;
  curv!: Float32Array;
  slope!: Float32Array;
  curb!: Uint8Array;
  lineLat!: Float32Array;
  lineCurv!: Float32Array;
  minX = Infinity;
  maxX = -Infinity;
  minZ = Infinity;
  maxZ = -Infinity;
  /** scratch result of locate() */
  q = { idx: 0, s: 0, lat: 0 };

  constructor(def: TrackDef) {
    this.def = def;
    const pts = densify(def.points.map(([x, z]) => [x * def.scale, z * def.scale] as P2));
    const curve = new THREE.CatmullRomCurve3(
      pts.map((p) => new THREE.Vector3(p[0], 0, p[1])),
      true,
      "centripetal"
    );
    curve.arcLengthDivisions = 6000;
    const len = curve.getLength();
    const n = Math.round(len / 2.5);
    const sp = curve.getSpacedPoints(n);
    this.n = n;
    this.length = len;
    this.ds = len / n;
    const f32 = () => new Float32Array(n);
    this.px = f32(); this.pz = f32(); this.py = f32();
    this.tx = f32(); this.tz = f32(); this.nx = f32(); this.nz = f32();
    this.curv = f32(); this.slope = f32(); this.lineLat = f32(); this.lineCurv = f32();
    this.curb = new Uint8Array(n);

    for (let i = 0; i < n; i++) {
      this.px[i] = sp[i].x;
      this.pz[i] = sp[i].z;
      this.minX = Math.min(this.minX, sp[i].x); this.maxX = Math.max(this.maxX, sp[i].x);
      this.minZ = Math.min(this.minZ, sp[i].z); this.maxZ = Math.max(this.maxZ, sp[i].z);
    }
    const heading = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = (i - 1 + n) % n;
      const b = (i + 1) % n;
      let dx = this.px[b] - this.px[a];
      let dz = this.pz[b] - this.pz[a];
      const d = Math.hypot(dx, dz) || 1;
      dx /= d; dz /= d;
      this.tx[i] = dx; this.tz[i] = dz;
      this.nx[i] = -dz; this.nz[i] = dx;
      heading[i] = Math.atan2(dx, dz);
    }
    for (let i = 0; i < n; i++) {
      const a = (i - 1 + n) % n;
      const b = (i + 1) % n;
      this.curv[i] = wrapAngle(heading[b] - heading[a]) / (2 * this.ds);
    }
    smoothClosed(this.curv, 8);

    // elevation profile (flat around the start/finish straight)
    const rnd = mulberry32(def.elevSeed * 7919 + 13);
    const ph = [rnd() * 6.283, rnd() * 6.283, rnd() * 6.283];
    const am = [1, 0.55, 0.3];
    for (let i = 0; i < n; i++) {
      const s = i * this.ds;
      let raw = 0;
      for (let k = 0; k < 3; k++) raw += am[k] * Math.sin((6.283185 * (k + 1) * s) / len + ph[k]);
      const e = 0.5 + raw / 3.7;
      const win = smoothstep(200, 520, s) * (1 - smoothstep(len - 620, len - 320, s));
      this.py[i] = 1.5 + def.elevation * e * win;
    }
    for (let i = 0; i < n; i++) {
      this.slope[i] = (this.py[(i + 1) % n] - this.py[(i - 1 + n) % n]) / (2 * this.ds);
    }

    // kerbs wherever the track is turning
    for (let i = 0; i < n; i++) {
      if (Math.abs(this.curv[i]) > 0.0055) {
        for (let k = -9; k <= 9; k++) this.curb[(i + k + n) % n] = 1;
      }
    }

    this.computeRacingLine();
  }

  /** coordinate-descent minimisation of bending energy inside the track limits */
  private computeRacingLine() {
    const n = this.n;
    const step = Math.max(2, Math.round(12 / this.ds));
    const M = Math.round(n / step);
    const idx = new Int32Array(M);
    for (let j = 0; j < M; j++) idx[j] = Math.round((j * n) / M) % n;
    const L = new Float64Array(M);
    const maxO = this.halfWidth - 1.7;
    const lam = 0.25;
    const X = (j: number) => this.px[idx[j]] + this.nx[idx[j]] * L[j];
    const Z = (j: number) => this.pz[idx[j]] + this.nz[idx[j]] * L[j];
    for (let it = 0; it < 1400; it++) {
      for (let j = 0; j < M; j++) {
        const a = (j - 2 + M) % M, b = (j - 1 + M) % M, c = (j + 1) % M, d = (j + 2) % M;
        const txp = ((4 + lam) * (X(b) + X(c)) - (X(a) + X(d))) / (6 + 2 * lam);
        const tzp = ((4 + lam) * (Z(b) + Z(c)) - (Z(a) + Z(d))) / (6 + 2 * lam);
        const i = idx[j];
        const o = (txp - this.px[i]) * this.nx[i] + (tzp - this.pz[i]) * this.nz[i];
        L[j] = Math.max(-maxO, Math.min(maxO, o));
      }
    }
    // cubic upsample to all samples
    for (let i = 0; i < n; i++) {
      const f = (i * M) / n;
      const j1 = Math.floor(f) % M;
      const t = f - Math.floor(f);
      const p0 = L[(j1 - 1 + M) % M], p1 = L[j1], p2 = L[(j1 + 1) % M], p3 = L[(j1 + 2) % M];
      const v = 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
      this.lineLat[i] = Math.max(-maxO, Math.min(maxO, v));
    }
    smoothClosed(this.lineLat, 10);
    // curvature of the racing line
    const qx = new Float32Array(n);
    const qz = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      qx[i] = this.px[i] + this.nx[i] * this.lineLat[i];
      qz[i] = this.pz[i] + this.nz[i] * this.lineLat[i];
    }
    const hd = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = (i - 3 + n) % n, b = (i + 3) % n;
      hd[i] = Math.atan2(qx[b] - qx[a], qz[b] - qz[a]);
    }
    for (let i = 0; i < n; i++) {
      const a = (i - 3 + n) % n, b = (i + 3) % n;
      const d = Math.hypot(qx[b] - qx[a], qz[b] - qz[a]) || 1;
      this.lineCurv[i] = wrapAngle(hd[b] - hd[a]) / d;
    }
    smoothClosed(this.lineCurv, 6);
  }

  private d2(i: number, x: number, z: number): number {
    const dx = this.px[i] - x;
    const dz = this.pz[i] - z;
    return dx * dx + dz * dz;
  }

  /** nearest sample by hill-climbing from a hint; fills this.q */
  locate(x: number, z: number, hint: number): { idx: number; s: number; lat: number } {
    const n = this.n;
    let best = ((hint % n) + n) % n;
    let bd = this.d2(best, x, z);
    for (let k = 0; k < 60; k++) {
      const a = (best + 1) % n;
      const b = (best - 1 + n) % n;
      const da = this.d2(a, x, z);
      const db = this.d2(b, x, z);
      if (da < bd && da <= db) { best = a; bd = da; }
      else if (db < bd) { best = b; bd = db; }
      else break;
    }
    if (bd > 3600) {
      for (let i = 0; i < n; i += 4) {
        const d = this.d2(i, x, z);
        if (d < bd) { bd = d; best = i; }
      }
      for (let k = -4; k <= 4; k++) {
        const i = (best + k + n) % n;
        const d = this.d2(i, x, z);
        if (d < bd) { bd = d; best = i; }
      }
    }
    const rx = x - this.px[best];
    const rz = z - this.pz[best];
    let s = best * this.ds + rx * this.tx[best] + rz * this.tz[best];
    if (s < 0) s += this.length;
    else if (s >= this.length) s -= this.length;
    this.q.idx = best;
    this.q.s = s;
    this.q.lat = rx * this.nx[best] + rz * this.nz[best];
    return this.q;
  }

  private lerpArr(arr: Float32Array, s: number): number {
    const n = this.n;
    let f = s / this.ds;
    f = ((f % n) + n) % n;
    const i = Math.floor(f);
    const t = f - i;
    return arr[i] * (1 - t) + arr[(i + 1) % n] * t;
  }

  heightAt(s: number): number { return this.lerpArr(this.py, s); }
  curvAt(s: number): number { return this.lerpArr(this.curv, s); }
  lineLatAt(s: number): number { return this.lerpArr(this.lineLat, s); }

  indexAt(s: number): number {
    const n = this.n;
    return ((Math.floor(s / this.ds) % n) + n) % n;
  }

  /** world position at distance s with lateral offset */
  posAt(s: number, lat: number, out: { x: number; y: number; z: number }) {
    const n = this.n;
    let f = s / this.ds;
    f = ((f % n) + n) % n;
    const i = Math.floor(f);
    const j = (i + 1) % n;
    const t = f - i;
    const nx = this.nx[i] * (1 - t) + this.nx[j] * t;
    const nz = this.nz[i] * (1 - t) + this.nz[j] * t;
    out.x = this.px[i] * (1 - t) + this.px[j] * t + nx * lat;
    out.z = this.pz[i] * (1 - t) + this.pz[j] * t + nz * lat;
    out.y = this.py[i] * (1 - t) + this.py[j] * t;
    return out;
  }

  headingAt(s: number): number {
    const i = this.indexAt(s);
    return Math.atan2(this.tx[i], this.tz[i]);
  }

  outline(step = 6): { x: number; z: number }[] {
    const out: { x: number; z: number }[] = [];
    for (let i = 0; i < this.n; i += step) out.push({ x: this.px[i], z: this.pz[i] });
    return out;
  }
}

const cache = new Map<string, TrackData>();
export function getTrackData(id: string): TrackData {
  let t = cache.get(id);
  if (!t) {
    const def = TRACKS.find((d) => d.id === id) ?? TRACKS[0];
    t = new TrackData(def);
    cache.set(id, t);
  }
  return t;
}

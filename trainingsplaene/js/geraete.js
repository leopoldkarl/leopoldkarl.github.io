// geraete.js — Garmin-Produktnummern aus FIT-Dateien -> Name der Uhr bzw. des
// Radcomputers. Abgeleitet aus dem FIT-Profil (Stand 21.225), Modelle ab etwa
// 2016, Regionalvarianten zusammengefasst. Unbekanntes bleibt ohne Namen.

const NUMMERN = {
  'Descent': [2859, 3143, 3258, 3542, 3702, 3930, 4005, 4132, 4222, 4223, 4442, 4518, 4588, 4802, 5026, 5226],
  'Edge 1030': [2713, 2924, 3095], 'Edge 1030 Plus': [3570, 3812], 'Edge 1040': [3843, 4305], 'Edge 1050': [4440],
  'Edge 1060': [4962], 'Edge 130': [3092], 'Edge 130 Plus': [3558, 3813], 'Edge 520 Plus': [3112, 3142],
  'Edge 530': [3121, 3349], 'Edge 540': [4061], 'Edge 550': [4633], 'Edge 820': [2530, 2599, 2600, 2628, 2629, 2630],
  'Edge 830': [3122, 3350], 'Edge 840': [4062], 'Edge 850': [4634], 'Edge Explore': [3011], 'Edge Explore 2': [4169],
  'Edge Explore 3': [4970], 'Edge Explore 3 Plus': [4972], 'Edge Explore 820': [2531], 'Edge MTB': [4655],
  'Enduro': [3638, 3872], 'Enduro 2': [4341], 'Enduro 3': [4575], 'Enduro 4': [5169],
  'epix': [2457, 3943, 3944, 4312, 4313, 4314], 'Forerunner 165': [4432], 'Forerunner 165 Music': [4433],
  'Forerunner 170': [4815], 'Forerunner 170 Music': [4814], 'Forerunner 235': [2431, 2733, 3144],
  'Forerunner 245': [3076, 3145], 'Forerunner 245 Music': [3077, 3321], 'Forerunner 255': [3992],
  'Forerunner 255 Music': [3990], 'Forerunner 255S': [3993], 'Forerunner 255S Music': [3991],
  'Forerunner 265': [4257], 'Forerunner 265S': [4258], 'Forerunner 30': [2891, 2977],
  'Forerunner 35': [2503, 2650, 2667, 2668, 2727, 2814], 'Forerunner 45': [3282, 3469],
  'Forerunner 55': [3869, 4033], 'Forerunner 570': [4570], 'Forerunner 570S': [4574], 'Forerunner 645': [2886, 3003],
  'Forerunner 645 Music': [2888, 3004], 'Forerunner 70': [4916], 'Forerunner 735 XT': [2533, 2534],
  'Forerunner 745': [3589, 3794], 'Forerunner 935': [2691, 2833], 'Forerunner 945': [3113, 3441],
  'Forerunner 945 LTE': [3652, 3978], 'Forerunner 955': [4024], 'Forerunner 965': [4315], 'Forerunner 970': [4565],
  'fēnix 3': [2407, 2408, 2413, 2432, 2473, 2474, 2475, 2476, 2477, 2675], 'fēnix 5': [2697, 2796],
  'fēnix 5 Plus': [3110], 'fēnix 5S': [2544, 2797], 'fēnix 5S Plus': [2900, 3134], 'fēnix 5X': [2604, 2798],
  'fēnix 5X Plus': [3111, 3135], 'fēnix 6': [3289, 3290, 3514, 3515], 'fēnix 6S': [3287, 3288, 3512, 3513],
  'fēnix 6X': [3291, 3516], 'fēnix 7': [3906, 3909], 'fēnix 7 Pro': [4375, 4595], 'fēnix 7S': [3905, 3908],
  'fēnix 7S Pro': [4374], 'fēnix 7X': [3907, 3910], 'fēnix 7X Pro': [4376], 'fēnix 8': [4532, 4533, 4534, 4536],
  'fēnix 8 Pro': [4631], 'fēnix 9': [5133, 5134], 'fēnix 9 Pro': [4952, 4953, 4954, 4955, 4956], 'fēnix E': [4666],
  'Instinct': [3126, 3466, 4155, 4583, 4584, 4678], 'Instinct 2': [3888, 3889, 4071, 4394],
  'Instinct 3': [4585, 4586, 4587, 4759],
  'MARQ': [3246, 3247, 3248, 3249, 3250, 3251, 3420, 3421, 3448, 3449, 3450, 3451, 3624, 3648, 3739, 3850, 4105, 4124, 4472, 5000],
  'Swim 2': [3405, 3639], 'tactix 7': [4135], 'tactix 8': [4775, 4776], 'Venu': [3226, 3737, 3740],
  'Venu 2': [3703, 3704, 3851, 3949, 3950, 4017], 'Venu 3': [4260, 4261], 'Venu 4': [4643, 4644],
  'Venu Sq': [3596, 3599, 3600, 3837], 'Venu Sq 2': [4115, 4116], 'Venu X1': [4603], 'vívoactive': [2497],
  'vívoactive 3': [2700, 2988, 3066, 3163, 3446, 3473], 'vívoactive 4': [3224, 3225, 3387, 3388, 3389],
  'vívoactive 5': [4426], 'vívoactive 6': [4625],
};

const NAMEN = new Map(Object.entries(NUMMERN).flatMap(([name, liste]) => liste.map((n) => [n, name])));

export const garminName = (nummer) => NAMEN.get(nummer) || null;

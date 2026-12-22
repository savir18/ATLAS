/** A small, varied travel history for the demo database. Coordinates are city centres. */
export interface SamplePlace {
  name: string;
  lat: number;
  lon: number;
  visits?: [string, string | null][]; // [start, end]
  wishlist?: 'low' | 'med' | 'high';
}

export const SAMPLE_PLACES: SamplePlace[] = [
  { name: 'Bengaluru', lat: 12.9716, lon: 77.5946, visits: [['2015-06-01', '2015-06-10'], ['2019', null], ['2023-03-12', '2023-03-15']] },
  { name: 'Mumbai', lat: 19.076, lon: 72.8777, visits: [['2016-12-20', '2016-12-27']] },
  { name: 'Jaipur', lat: 26.9124, lon: 75.7873, visits: [['2017-02', null]] },
  { name: 'Kochi', lat: 9.9312, lon: 76.2673, visits: [['2018-08-04', '2018-08-09']] },
  { name: 'Leh', lat: 34.1526, lon: 77.5771, visits: [['2021-07-02', '2021-07-14']] },
  { name: 'Shillong', lat: 25.5788, lon: 91.8933, visits: [['2022-10-21', '2022-10-25']] },
  { name: 'Kathmandu', lat: 27.7172, lon: 85.324, visits: [['2018-04-10', '2018-04-28']] },
  { name: 'Colombo', lat: 6.9271, lon: 79.8612, visits: [['2019-01-05', '2019-01-12']] },
  { name: 'Bangkok', lat: 13.7563, lon: 100.5018, visits: [['2016-04-11', '2016-04-15']] },
  { name: 'Singapore', lat: 1.3521, lon: 103.8198, visits: [['2016-04-16', '2016-04-19']] },
  { name: 'Tokyo', lat: 35.6762, lon: 139.6503, visits: [['2024-03-28', '2024-04-04']] },
  { name: 'Kyoto', lat: 35.0116, lon: 135.7681, visits: [['2024-04-05', '2024-04-09']] },
  { name: 'Istanbul', lat: 41.0082, lon: 28.9784, visits: [['2019-09-14', '2019-09-18']] },
  { name: 'Lisbon', lat: 38.7223, lon: -9.1393, visits: [['2019-09-20', '2019-09-25']] },
  { name: 'Barcelona', lat: 41.3874, lon: 2.1686, visits: [['2019-09-26', '2019-09-30']] },
  { name: 'Paris', lat: 48.8566, lon: 2.3522, visits: [['2014', null]] },
  { name: 'Edinburgh', lat: 55.9533, lon: -3.1883, visits: [['2022-05-03', '2022-05-07']] },
  { name: 'Reykjavík', lat: 64.1466, lon: -21.9426, visits: [['2022-05-09', '2022-05-15']] },
  { name: 'Tromsø', lat: 69.6492, lon: 18.9553, visits: [['2023-01-20', '2023-01-24']] },
  { name: 'Nairobi', lat: -1.2921, lon: 36.8219, visits: [['2020-02-01', '2020-02-05']] },
  { name: 'Moshi', lat: -3.3349, lon: 37.3404, visits: [['2020-02-06', '2020-02-13']] },
  { name: 'Cape Town', lat: -33.9249, lon: 18.4241, visits: [['2020-02-15', '2020-02-21']] },
  { name: 'Marrakesh', lat: 31.6295, lon: -7.9811, visits: [['2018-11', null]] },
  { name: 'New York', lat: 40.7128, lon: -74.006, visits: [['2017-10-02', '2017-10-09']] },
  { name: 'San Francisco', lat: 37.7749, lon: -122.4194, visits: [['2017-10-11', '2017-10-16']] },
  { name: 'Mexico City', lat: 19.4326, lon: -99.1332, visits: [['2025-11-01', '2025-11-06']] },
  { name: 'Cusco', lat: -13.532, lon: -71.9675, visits: [['2025-11-10', '2025-11-17']] },
  { name: 'Buenos Aires', lat: -34.6037, lon: -58.3816, visits: [['2025-11-20', '2025-11-25']] },
  { name: 'Sydney', lat: -33.8688, lon: 151.2093, visits: [['2021-12-24', '2022-01-02']] },
  { name: 'Queenstown', lat: -45.0312, lon: 168.6626, visits: [['2022-01-04', '2022-01-10']] },
  { name: 'Hanoi', lat: 21.0278, lon: 105.8342, wishlist: 'high' },
  { name: 'Ushuaia', lat: -54.8019, lon: -68.303, wishlist: 'med' },
  { name: 'Ulaanbaatar', lat: 47.8864, lon: 106.9057, wishlist: 'med' },
  { name: 'Lhasa', lat: 29.6525, lon: 91.1721, wishlist: 'high' },
  { name: 'Zanzibar City', lat: -6.1659, lon: 39.2026, wishlist: 'low' },
  { name: 'Hampi', lat: 15.335, lon: 76.46, wishlist: 'high' },
];

/** Sample trips: names and the places they visit, in order. */
export const SAMPLE_TRIPS: { name: string; status: 'completed' | 'planned'; start: string; end: string; stops: string[] }[] = [
  { name: 'Iberia and Istanbul', status: 'completed', start: '2019-09-14', end: '2019-09-30', stops: ['Istanbul', 'Lisbon', 'Barcelona'] },
  { name: 'Kilimanjaro and the Cape', status: 'completed', start: '2020-02-01', end: '2020-02-21', stops: ['Nairobi', 'Moshi', 'Cape Town'] },
  { name: 'Vietnam and Mongolia', status: 'planned', start: '2027-04-01', end: '2027-04-24', stops: ['Hanoi', 'Ulaanbaatar'] },
];

// Speeds an Elan 333 with jib, code 0 and gennaker reaches when sailed well: smoothed 90th percentile of the
// speed through water in 983 logged minutes. Best supported at 7-18 knots of wind and 40-140 degrees.
// Boat speed in knots over true wind speed in knots (rows) and true wind angle in degrees (columns)
export default {
    tws: [7, 9, 11, 13, 15, 18],
    twa: [0, 35, 42, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160],
    speed: [
        [0, 3.3, 3.8, 4.3, 4.8, 5.1, 5.3, 5.3, 5.2, 5.0, 4.6, 4.1, 3.6, 2.9, 2.2],
        [0, 4.2, 4.6, 5.1, 5.5, 5.8, 5.9, 6.0, 5.9, 5.7, 5.4, 5.0, 4.5, 4.0, 3.4],
        [0, 4.9, 5.3, 5.6, 6.0, 6.2, 6.4, 6.4, 6.4, 6.2, 5.9, 5.6, 5.2, 4.8, 4.3],
        [0, 5.4, 5.8, 6.1, 6.4, 6.6, 6.7, 6.8, 6.7, 6.6, 6.3, 6.1, 5.8, 5.4, 5.0],
        [0, 5.9, 6.1, 6.4, 6.7, 6.9, 7.0, 7.0, 7.0, 6.9, 6.7, 6.5, 6.2, 5.9, 5.6],
        [0, 6.4, 6.6, 6.8, 7.0, 7.2, 7.3, 7.3, 7.3, 7.2, 7.1, 6.9, 6.7, 6.5, 6.4]
    ]
};

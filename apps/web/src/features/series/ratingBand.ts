/** The five bands of the five-star scale, worst first: a half-star apart at the edges. */
export function ratingBand(average: number): 1 | 2 | 3 | 4 | 5 {
  if (average >= 4.5) return 5;
  if (average >= 3.5) return 4;
  if (average >= 2.5) return 3;
  if (average >= 1.5) return 2;
  return 1;
}

/** Shared nutrient shape — mirrors client/src/domain/types Nutrients. */
export interface Nutrients {
  kcal: number | null;
  kj: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  saturated_fat_g: number | null;
  fiber_g: number | null;
  sugars_g: number | null;
  sodium_mg: number | null;
  cholesterol_mg: number | null;
}

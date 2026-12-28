/* The Fenton preterm growth chart's table is not in this copy of Bramble.
 *
 * The chart's numbers (LMS parameters by day of postmenstrual age) are given out by its authors on request and are
 * not ours to publish: see ucalgary.ca/fenton, "Obtain Data". Without a table every screen reads a baby born early
 * against the WHO standard from the due date, by corrected age.
 *
 * To switch the preterm chart on in your own copy, obtain the table from the authors and export it here in the
 * shape of `FentonTable` (./fenton.ts): the edition's name, its citation, the last day it covers, the first day of
 * each measurement, and one [L, M, S] row a day for girls and boys (weight in kg, length and head in cm). History,
 * the Profile page and the pediatrician report then use it until 50 weeks (src/lib/growth-reference.ts). */
import type { FentonTable } from './fenton'

export const FENTON: FentonTable | null = null

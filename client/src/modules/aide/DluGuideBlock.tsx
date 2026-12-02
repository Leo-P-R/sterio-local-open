/**
 * Barème de DLU, le même que le popup de la fiche Dispositif.
 *
 * Les tableaux viennent des constantes déjà affichées à la création
 * ou à la modification d’un dispositif. Rien n’est recalculé ici.
 */

import {
  DLU_GUIDE_BAREME,
  DLU_GUIDE_GATE_BEFORE_SECTION_INDEX,
  DLU_GUIDE_INTRO,
  DLU_GUIDE_POINTS_GATE,
  DLU_GUIDE_SECTIONS,
} from '../dispositifs/dluCalculationGuide';
import styles from './AidePage.module.css';

/**
 * Affiche le mode de calcul et le barème, avec défilement horizontal
 * si la fenêtre est trop étroite pour le tableau.
 */
export function DluGuideBlock() {
  return (
    <div className={styles.dlu}>
      <p className={styles.dluIntro}>{DLU_GUIDE_INTRO}</p>
      <section className={styles.dluBlock} aria-labelledby="aide-dlu-mode">
        <h3 id="aide-dlu-mode" className={styles.dluBlockTitle}>
          A — Mode de calcul
        </h3>
        {DLU_GUIDE_SECTIONS.map((section, index) => (
          <div key={section.title} className={styles.dluSection}>
            {index === DLU_GUIDE_GATE_BEFORE_SECTION_INDEX ? (
              <p className={styles.dluGate}>{DLU_GUIDE_POINTS_GATE}</p>
            ) : null}
            <h4 className={styles.dluSectionTitle}>{section.title}</h4>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">Option</th>
                    <th scope="col" className={styles.pointsCol}>
                      Points
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {section.options.map((option) => (
                    <tr key={option.label}>
                      <td>{option.label}</td>
                      <td className={styles.pointsCol}>{option.points}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {section.note ? <p className={styles.dluNote}>{section.note}</p> : null}
          </div>
        ))}
      </section>
      <section className={styles.dluBlock} aria-labelledby="aide-dlu-bareme">
        <h3 id="aide-dlu-bareme" className={styles.dluBlockTitle}>
          B — Barème
        </h3>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Points</th>
                <th scope="col">Péremption</th>
              </tr>
            </thead>
            <tbody>
              {DLU_GUIDE_BAREME.map((row) => (
                <tr key={row.pointsRange}>
                  <td>{row.pointsRange}</td>
                  <td>{row.duration}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

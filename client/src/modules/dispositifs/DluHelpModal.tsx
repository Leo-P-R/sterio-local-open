/**
 * Popup d’aide — mode de calcul et barème de la DLU (ADF).
 *
 * Lecture seule : phrase d’en-tête + tableaux du guide. Aucun calcul
 * automatique : l’utilisateur reporte lui-même la durée en jours dans
 * le champ DLU du formulaire Dispositif.
 */

import { Modal } from '../../components/Modal';
import {
  DLU_GUIDE_BAREME,
  DLU_GUIDE_GATE_BEFORE_SECTION_INDEX,
  DLU_GUIDE_INTRO,
  DLU_GUIDE_POINTS_GATE,
  DLU_GUIDE_SECTIONS,
} from './dluCalculationGuide';
import styles from './DluHelpModal.module.css';

export interface DluHelpModalProps {
  /** Ferme le popup d’aide (le formulaire Dispositif reste ouvert). */
  onClose: () => void;
}

/**
 * Affiche le guide ADF de calcul de la DLU dans une modale large scrollable.
 */
export function DluHelpModal({ onClose }: DluHelpModalProps) {
  return (
    <Modal title="Calcul de la DLU" onClose={onClose} size="wide">
      <p className={styles.intro}>{DLU_GUIDE_INTRO}</p>

      <section className={styles.block} aria-labelledby="dlu-mode-calcul">
        <h3 id="dlu-mode-calcul" className={styles.blockTitle}>
          A — Mode de calcul
        </h3>

        {DLU_GUIDE_SECTIONS.map((section, index) => (
          <div key={section.title} className={styles.section}>
            {index === DLU_GUIDE_GATE_BEFORE_SECTION_INDEX ? (
              <p className={styles.gate}>{DLU_GUIDE_POINTS_GATE}</p>
            ) : null}

            <h4 className={styles.sectionTitle}>{section.title}</h4>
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
            {section.note ? <p className={styles.note}>{section.note}</p> : null}
          </div>
        ))}
      </section>

      <section className={styles.block} aria-labelledby="dlu-bareme">
        <h3 id="dlu-bareme" className={styles.blockTitle}>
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
    </Modal>
  );
}

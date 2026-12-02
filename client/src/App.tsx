/**
 * Racine React — routeur des modules Stério (PRD §5).
 *
 * Application locale : les routes métier sont accessibles directement,
 * sans compte ni session.
 */

import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';

import { AppLayout } from './layout/AppLayout';
import { CycleDetailPage } from './modules/cycles/CycleDetailPage';
import { DashboardPage } from './modules/dashboard/DashboardPage';
import { DispositifsPage } from './modules/dispositifs/DispositifsPage';
import { DossiersTracabilitePage } from './modules/dossiers-tracabilite/DossiersTracabilitePage';
import { NouveauDossierPage } from './modules/dossiers-tracabilite/NouveauDossierPage';
import { EtiquettesPage } from './modules/etiquettes/EtiquettesPage';
import { OperateursPage } from './modules/operateurs/OperateursPage';
import { AidePage } from './modules/aide/AidePage';
import { ParametresPage } from './modules/parametres/ParametresPage';
import { SterilisateursPage } from './modules/sterilisateurs/SterilisateursPage';

/**
 * Déclare les routes navigables de l’application locale.
 */
export function App() {
  return (
    <BrowserRouter>
      <AppLayout>
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/etiquettes" element={<EtiquettesPage />} />
          <Route path="/etiquettes/test" element={<EtiquettesPage />} />
          <Route path="/cycles/:id" element={<CycleDetailPage />} />
          <Route path="/dispositifs" element={<DispositifsPage />} />
          <Route path="/sterilisateurs" element={<SterilisateursPage />} />
          <Route path="/operateurs" element={<OperateursPage />} />
          <Route path="/dossiers-tracabilite" element={<DossiersTracabilitePage />} />
          <Route
            path="/dossiers-tracabilite/nouveau"
            element={<NouveauDossierPage />}
          />
          <Route path="/parametres" element={<ParametresPage />} />
          <Route path="/aide" element={<AidePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AppLayout>
    </BrowserRouter>
  );
}

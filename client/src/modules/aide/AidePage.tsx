/**
 * Page Aide.
 *
 * Recherche locale, sans mémoire du navigateur. Le contact copie du
 * texte ou ouvre la messagerie : l’application n’envoie rien.
 */

import { CircleHelp } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';

import { fetchBackupStatus } from '../../api/backup';
import { fetchDesktopAbout } from '../../api/desktop';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Input } from '../../components/Input';
import { PageHeader } from '../../components/PageHeader';
import pageStyles from '../page.module.css';
import { DluGuideBlock } from './DluGuideBlock';
import { FaqItem } from './FaqItem';
import { HELP_CONTACT, SUPPORT_EMAIL, type HelpBlock } from './helpContent';
import { contactMatches, filterHelp } from './helpSearch';
import styles from './AidePage.module.css';
import { formatSupportReport } from './supportReport';

/** Copie un texte. Le presse-papiers du navigateur suffit, sans stockage. */
async function copyText(value: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }
  const area = document.createElement('textarea');
  area.value = value;
  area.setAttribute('readonly', '');
  document.body.append(area);
  area.select();
  const copied = document.execCommand('copy');
  area.remove();
  if (!copied) {
    throw new Error('copie impossible');
  }
}

function AnswerBlocks({ blocks }: { blocks: HelpBlock[] }) {
  return (
    <>
      {blocks.map((block, index) => {
        if (block.type === 'dlu') {
          return <DluGuideBlock key={`dlu-${index}`} />;
        }
        if (block.type === 'ul') {
          return (
            <ul key={`ul-${index}`} className={styles.answerList}>
              {block.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          );
        }
        return <p key={`p-${index}`}>{block.text}</p>;
      })}
    </>
  );
}

/**
 * Aide du cabinet : premiers pas, questions, glossaire et contact.
 */
export function AidePage() {
  const location = useLocation();
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);

  const sections = useMemo(() => filterHelp(query), [query]);
  const showContact = contactMatches(query);
  const nothing = sections.length === 0 && !showContact;

  const announce = async (action: () => Promise<string>): Promise<void> => {
    setCopying(true);
    try {
      setNotice(await action());
    } catch {
      setNotice(HELP_CONTACT.copyFailed);
    } finally {
      setCopying(false);
    }
  };

  return (
    <section className={pageStyles.page}>
      <PageHeader
        icon={CircleHelp}
        title="Aide"
        subtitle="Traçabilité, usage quotidien et dépannage."
      />

      <div className={styles.wrap}>
        <Input
          label="Rechercher"
          type="search"
          value={query}
          placeholder="Un mot, une question…"
          onChange={(event) => {
            setQuery(event.target.value);
            setNotice(null);
          }}
          autoComplete="off"
        />

        {nothing ? (
          <p className={styles.empty} role="status">
            Aucun résultat.
          </p>
        ) : null}

        {sections.map((section) => (
          <section key={section.id} id={section.id} className={styles.section} aria-labelledby={`${section.id}-titre`}>
            <h2 id={`${section.id}-titre`} className={styles.sectionTitle}>
              {section.title}
            </h2>
            {section.intro ? <p className={styles.intro}>{section.intro}</p> : null}
            {section.steps ? (
              <ol className={styles.steps}>
                {section.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            ) : null}
            {section.bullets ? (
              <ul className={styles.bullets}>
                {section.bullets.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            ) : null}
            {section.entries ? (
              <div className={styles.list}>
                {section.entries.map((entry) => (
                  <FaqItem key={`${entry.id}-${location.hash}`} id={entry.id} question={entry.question}>
                    <AnswerBlocks blocks={entry.blocks} />
                  </FaqItem>
                ))}
              </div>
            ) : null}
            {section.glossary ? (
              <dl className={styles.glossary}>
                {section.glossary.map((item) => (
                  <div key={item.term} className={styles.glossItem}>
                    <dt>{item.term}</dt>
                    <dd>{item.text}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </section>
        ))}

        {showContact ? (
          <Card title={HELP_CONTACT.title} id={HELP_CONTACT.id} className={styles.contact}>
            <p className={styles.intro}>{HELP_CONTACT.lead}</p>
            <p className={styles.email}>{SUPPORT_EMAIL}</p>
            <div className={styles.contactActions}>
              <Button
                type="button"
                variant="secondary"
                disabled={copying}
                onClick={() => {
                  void announce(async () => {
                    await copyText(SUPPORT_EMAIL);
                    return HELP_CONTACT.addressCopied;
                  });
                }}
              >
                {HELP_CONTACT.copyAddress}
              </Button>
              <a className={styles.mail} href={`mailto:${SUPPORT_EMAIL}`}>
                {HELP_CONTACT.write}
              </a>
            </div>
            <div className={styles.contactActions}>
              <Button
                type="button"
                variant="secondary"
                disabled={copying}
                onClick={() => {
                  void announce(async () => {
                    const [about, backup] = await Promise.all([
                      fetchDesktopAbout(),
                      fetchBackupStatus(),
                    ]);
                    await copyText(
                      formatSupportReport({
                        appVersion: about.appVersion,
                        platformLabel: about.platformLabel,
                        dataDir: about.dataDir,
                        lastSuccessAt: backup.lastSuccessAt,
                        lastResult: backup.lastResult,
                        lastErrorMessage: backup.lastErrorMessage,
                      }),
                    );
                    return HELP_CONTACT.supportCopied;
                  });
                }}
              >
                {HELP_CONTACT.copySupport}
              </Button>
            </div>
            <p className={styles.hint}>{HELP_CONTACT.hint}</p>
            {notice ? (
              <p className={styles.notice} role="status">
                {notice}
              </p>
            ) : null}
          </Card>
        ) : null}
      </div>
    </section>
  );
}

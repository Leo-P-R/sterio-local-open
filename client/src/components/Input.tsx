/**
 * Champ de saisie neumorphique — style « inset » pour signaler la zone éditable.
 */

import { Eye, EyeOff } from 'lucide-react';
import { useState, type InputHTMLAttributes } from 'react';
import styles from './Input.module.css';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  /** Libellé accessible associé au champ (toujours recommandé). */
  label: string;
  /** Message d’aide ou d’erreur sous le champ. */
  hint?: string;
}

/**
 * Champ texte avec label visible, adapté au thème émeraude / off-white.
 * Les champs `type="password"` exposent un bouton œil pour afficher le secret.
 */
export function Input({
  label,
  hint,
  id,
  className,
  type = 'text',
  ...rest
}: InputProps) {
  const inputId = id ?? rest.name ?? label.replace(/\s+/g, '-').toLowerCase();
  const isPassword = type === 'password';
  const [revealed, setRevealed] = useState(false);
  const inputType = isPassword && revealed ? 'text' : type;
  const classes = [
    styles.input,
    isPassword ? styles.inputWithReveal : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={inputId}>
        {label}
      </label>
      <span className={styles.inputWrap}>
        <input id={inputId} className={classes} type={inputType} {...rest} />
        {isPassword ? (
          <button
            type="button"
            className={styles.revealButton}
            onClick={() => setRevealed((current) => !current)}
            aria-label={
              revealed ? 'Masquer le mot de passe' : 'Afficher le mot de passe'
            }
            aria-pressed={revealed}
          >
            {revealed ? (
              <EyeOff size={18} strokeWidth={2} aria-hidden />
            ) : (
              <Eye size={18} strokeWidth={2} aria-hidden />
            )}
          </button>
        ) : null}
      </span>
      {hint ? <span className={styles.hint}>{hint}</span> : null}
    </div>
  );
}

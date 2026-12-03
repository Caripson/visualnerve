import { VaultLanguageSelect } from './VaultLanguageSelect';
import { useI18n, type Translate } from '../i18n';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Modal } from '../components/Modal';
import { BackupSecurityNotice } from './BackupSecurityNotice';
import { VaultPasswordFields } from './VaultPasswordFields';
import { VaultRecoveryNotice } from './VaultRecoveryNotice';
import type { VaultSession } from './vault-session';
import { defaultVaultSessionPolicy } from './vault-storage';

function VaultGateError({ message, t }: { message: string; t: Translate }) {
  const [format, setFormat] = useState<(message: string, t: Translate) => string>();
  useEffect(() => {
    let active = true;
    void import('../components/localized-feedback').then(
      ({ localizedFeedback }) => {
        if (active) setFormat(() => localizedFeedback);
      },
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, []);
  return format?.(message, t) ?? message;
}

/** Mounts the workspace only after unlocking AND opening its encrypted repository. */
export function VaultGate({
  session,
  openWorkspace,
  children,
}: {
  session: VaultSession;
  openWorkspace: () => Promise<void>;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const [initialized, setInitialized] = useState(false);
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [recovering, setRecovering] = useState(false);
  const [recoveryInput, setRecoveryInput] = useState('');
  const [newRecovery, setNewRecovery] = useState('');
  const [awaitingRecovery, setAwaitingRecovery] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sessionTimerEnabled, setSessionTimerEnabled] = useState(true);
  useEffect(() => {
    let active = true;
    void session
      .initialize()
      .then(async () => {
        const enabled = await session.getStartupTimerEnabled();
        if (active) {
          setSessionTimerEnabled(enabled);
          setInitialized(true);
        }
      })
      .catch((error: unknown) => {
        if (active) setError((error as Error).message);
      });
    return () => {
      active = false;
    };
  }, [session]);
  useEffect(
    () =>
      session.onLock(() => {
        setSessionTimerEnabled(session.getSnapshot().sessionTimerEnabled !== false);
        setPassword('');
        setConfirmation('');
        setRecoveryInput('');
        setNewRecovery('');
        setAwaitingRecovery(false);
        setReady(false);
        setRecovering(false);
      }),
    [session],
  );
  useEffect(() => {
    if (snapshot.status !== 'unlocked' || awaitingRecovery) return;
    let active = true;
    const openingEpoch = snapshot.epoch;
    void openWorkspace()
      .then(() => {
        if (active) setReady(true);
      })
      .catch((error: unknown) => {
        if (
          !active ||
          session.getSnapshot().status !== 'unlocked' ||
          session.getSnapshot().epoch !== openingEpoch
        )
          return;
        setError((error as Error).message);
        void session.lock().catch(() => undefined);
      });
    return () => {
      active = false;
    };
  }, [snapshot.status, snapshot.epoch, awaitingRecovery, openWorkspace, session]);
  if (snapshot.status === 'unlocked' && ready && !awaitingRecovery) return children;
  const setup =
    snapshot.status === 'uninitialized' || (snapshot.status === 'unlocking' && !snapshot.vaultId);
  const title = newRecovery
    ? t('security.gate.saveRecoveryTitle')
    : setup
      ? t('security.gate.setupTitle')
      : recovering
        ? t('security.gate.recoverTitle')
        : t('security.gate.unlockTitle');
  return (
    <Modal title={title} close={() => {}} dismissible={false}>
      <VaultLanguageSelect />
      {!initialized ? (
        <p role="status">
          {error ? <VaultGateError message={error} t={t} /> : t('security.gate.checking')}
        </p>
      ) : newRecovery ? (
        <VaultRecoveryNotice
          recoveryKey={newRecovery}
          continue={() => {
            setNewRecovery('');
            setAwaitingRecovery(false);
            setRecovering(false);
          }}
        />
      ) : snapshot.status === 'unlocked' ? (
        <p role="status">{t('security.gate.opening')}</p>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (busy) return;
            if ((setup || recovering) && (password.length < 12 || password !== confirmation)) {
              setError('Use at least 12 characters and enter the same password twice.');
              return;
            }
            setError('');
            setBusy(true);
            if (setup || recovering) setAwaitingRecovery(true);
            void (async () => {
              try {
                if (setup)
                  setNewRecovery(
                    (
                      await session.setup(password, {
                        ...defaultVaultSessionPolicy,
                        sessionTimerEnabled,
                      })
                    ).recoveryKey,
                  );
                else if (recovering)
                  setNewRecovery((await session.recover(recoveryInput, password)).recoveryKey);
                else await session.unlock(password, sessionTimerEnabled);
              } catch (error) {
                setError((error as Error).message);
                setAwaitingRecovery(false);
              } finally {
                setPassword('');
                setConfirmation('');
                setRecoveryInput('');
                setBusy(false);
              }
            })();
          }}
        >
          <p>
            {setup
              ? t('security.gate.setupExplanation')
              : t('security.gate.localPasswordExplanation')}
          </p>
          {recovering && (
            <label className="field">
              <span>{t('security.credential.recoveryKey')}</span>
              <input
                type="password"
                autoComplete="off"
                value={recoveryInput}
                onChange={(event) => setRecoveryInput(event.target.value)}
                required
                disabled={busy}
              />
            </label>
          )}
          <VaultPasswordFields
            password={password}
            confirmation={confirmation}
            setPassword={setPassword}
            setConfirmation={setConfirmation}
            disabled={busy}
            confirm={setup || recovering}
          />
          {!recovering && (
            <>
              <label className="check-field">
                <input
                  type="checkbox"
                  checked={sessionTimerEnabled}
                  onChange={(event) => setSessionTimerEnabled(event.target.checked)}
                  disabled={busy}
                  aria-describedby="startup-session-timer-description"
                />
                <span>{t('security.sessionTimer.enabled')}</span>
              </label>
              <p className="muted" id="startup-session-timer-description">
                {sessionTimerEnabled
                  ? t('security.sessionTimer.enabledDescription')
                  : t('security.sessionTimer.disabledWarning')}
              </p>
            </>
          )}
          {(setup || recovering) && <BackupSecurityNotice encrypted />}
          {error && (
            <p role="alert" className="form-error">
              <VaultGateError message={error} t={t} />
            </p>
          )}
          <div className="modal-actions">
            {!setup && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setRecovering(!recovering);
                  setError('');
                  setPassword('');
                  setConfirmation('');
                  setRecoveryInput('');
                }}
              >
                {recovering ? t('security.gate.usePassword') : t('security.gate.useRecoveryKey')}
              </button>
            )}
            <button className="primary" type="submit" disabled={busy}>
              {busy
                ? t('security.gate.wait')
                : setup
                  ? t('security.gate.create')
                  : recovering
                    ? t('security.gate.setNewPassword')
                    : t('security.gate.unlock')}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

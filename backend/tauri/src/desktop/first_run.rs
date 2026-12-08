//! Chooses which window an app entry request shows and completes the first-run handoff.

use anyhow::{Context as _, Result};
use nyanpasu_core::client::{NyanpasuClient, first_run::FirstRunStatus};
use tauri::{AppHandle, Manager as _};

use crate::{
    consts::{FIRST_RUN_WINDOW_LABEL, MAIN_WINDOW_LABEL},
    window::{
        WindowManager,
        kinds::{FirstRunWindow, MainWindow},
    },
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EntryTrigger {
    Startup,
    User,
    Hotkey,
    DeepLink,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum EntryWindow {
    FirstRun,
    Main,
    Nothing,
}

fn entry_window(status: &FirstRunStatus, trigger: EntryTrigger, silent_start: bool) -> EntryWindow {
    if status.notice_required() {
        EntryWindow::FirstRun
    } else if trigger == EntryTrigger::Startup && silent_start {
        EntryWindow::Nothing
    } else {
        EntryWindow::Main
    }
}

/// Every entry into the app's main UI goes through this decision, including silent startup.
pub fn open_app_entry(app: &AppHandle, trigger: EntryTrigger) -> Result<()> {
    let windows = app
        .try_state::<WindowManager>()
        .context("window manager is not ready")?;
    let client = app
        .try_state::<NyanpasuClient>()
        .context("application client is not ready")?;
    let status = client.first_run_status();
    let silent_start = client.app_config_snapshot().enable_silent_start;
    match entry_window(&status, trigger, silent_start) {
        EntryWindow::FirstRun => windows.open(&FirstRunWindow, None).map(drop),
        EntryWindow::Main
            if trigger == EntryTrigger::Hotkey && windows.is_wanted(MAIN_WINDOW_LABEL) =>
        {
            windows.close(MAIN_WINDOW_LABEL);
            Ok(())
        }
        EntryWindow::Main => enter_main_window(&windows),
        EntryWindow::Nothing => Ok(()),
    }
}

/// Do not dismiss the setup window until building or focusing the main window succeeds.
fn enter_main_window(windows: &WindowManager) -> Result<()> {
    open_then_dismiss(
        || windows.open(&MainWindow, None).map(drop),
        || windows.close(FIRST_RUN_WINDOW_LABEL),
    )
}

fn open_then_dismiss(
    open_main: impl FnOnce() -> Result<()>,
    dismiss_first_run: impl FnOnce(),
) -> Result<()> {
    open_main()?;
    dismiss_first_run();
    Ok(())
}

/// Closing an unaccepted notice is declining; after commitment closing only dismisses a window.
pub fn on_first_run_dismissed(app: &AppHandle) {
    let client = app.state::<NyanpasuClient>();
    if client.first_run_status().notice_required() {
        crate::utils::help::quit_application(app);
    } else {
        #[cfg(target_os = "macos")]
        if !app.state::<WindowManager>().is_wanted(MAIN_WINDOW_LABEL) {
            crate::utils::dock::macos::hide_dock_icon();
        }
    }
}

#[cfg(test)]
mod tests {
    use jiff::Timestamp;
    use nyanpasu_config::application::{I18nLanguage, NoticeRevision};
    use nyanpasu_core::client::{
        NyanpasuClient,
        first_run::{FirstRunStatus, NoticeStatus, USAGE_NOTICE_REVISION},
        test_support,
    };
    use std::cell::RefCell;

    use super::{EntryTrigger, EntryWindow, entry_window, open_then_dismiss};

    #[test]
    fn every_entry_respects_pending_notice_even_in_silent_start() {
        let required = FirstRunStatus {
            notice: NoticeStatus::Required {
                revision: NoticeRevision(1),
                previous: None,
            },
        };
        let accepted = FirstRunStatus {
            notice: NoticeStatus::Accepted {
                revision: NoticeRevision(1),
                accepted_at: Timestamp::UNIX_EPOCH,
            },
        };
        for (trigger, silent_start, accepted_entry) in [
            (EntryTrigger::Startup, false, EntryWindow::Main),
            (EntryTrigger::Startup, true, EntryWindow::Nothing),
            (EntryTrigger::User, false, EntryWindow::Main),
            (EntryTrigger::User, true, EntryWindow::Main),
            (EntryTrigger::Hotkey, false, EntryWindow::Main),
            (EntryTrigger::Hotkey, true, EntryWindow::Main),
            (EntryTrigger::DeepLink, false, EntryWindow::Main),
            (EntryTrigger::DeepLink, true, EntryWindow::Main),
        ] {
            assert_eq!(
                entry_window(&required, trigger, silent_start),
                EntryWindow::FirstRun
            );
            assert_eq!(
                entry_window(&accepted, trigger, silent_start),
                accepted_entry
            );
        }
    }

    #[tokio::test]
    async fn a_failed_main_open_leaves_setup_present_and_retry_dismisses_it_only_after_opening() {
        let dir = tempfile::tempdir().unwrap();
        let args = test_support::test_client_args_with_endpoint(
            &dir,
            test_support::TestControlEndpoint::succeeding(),
            test_support::profile_test_adapters(&dir),
        )
        .await;
        let client = NyanpasuClient::try_new(args).await.unwrap();
        client
            .accept_usage_notice(USAGE_NOTICE_REVISION, I18nLanguage::English)
            .await
            .unwrap();
        let committed = client.app_config_snapshot().first_run;
        let steps = RefCell::new(Vec::new());
        assert!(
            open_then_dismiss(
                || {
                    steps.borrow_mut().push("failed open");
                    Err(anyhow::anyhow!("main unavailable"))
                },
                || steps.borrow_mut().push("dismiss"),
            )
            .is_err()
        );
        assert_eq!(*steps.borrow(), ["failed open"]);
        assert_eq!(client.app_config_snapshot().first_run, committed);
        // The dismissal guard reads this committed status, so it cannot
        // treat closing the preserved setup window as a decline.
        assert!(!client.first_run_status().notice_required());
        open_then_dismiss(
            || {
                steps.borrow_mut().push("open");
                Ok(())
            },
            || steps.borrow_mut().push("dismiss"),
        )
        .unwrap();
        assert_eq!(*steps.borrow(), ["failed open", "open", "dismiss"]);
        assert_eq!(client.app_config_snapshot().first_run, committed);
        client.request_shutdown();
        client.wait_shutdown().await;
    }
}

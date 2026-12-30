use opencode_service::delegate;
use opencode_util::error;

pub fn run() -> error::Result<()> {
    // The TypeScript binary replaces this process, so this process's queued records go first.
    crate::telemetry::flush();
    Err(delegate::forward().into())
}

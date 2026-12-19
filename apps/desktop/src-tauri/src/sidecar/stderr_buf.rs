//! Sidecar stderr 诊断缓冲：同时保留首个致命错误摘要与末尾日志，避免长堆栈或关机同步日志冲掉核心报错头。

use std::collections::VecDeque;

const TAIL_LIMIT: usize = 16;
const HEADLINE_LIMIT: usize = 6;

fn is_diagnostic_header(line: &str) -> bool {
    let trimmed = line.trim();
    trimmed.starts_with("[FATAL]")
        || trimmed.starts_with("[ASSERT")
        || trimmed.starts_with("[CPU EXCEPTION]")
        || trimmed.starts_with("[UNMAPPED MEM]")
        || trimmed.starts_with("Traceback (most recent call last):")
        || trimmed.starts_with("UcError")
}

/// 在保留最近 N 行 stderr 的同时锁存首个崩溃/断言摘要块，确保崩溃弹窗始终能看到根因。
#[derive(Debug, Default)]
pub struct StderrDiagnosticBuffer {
    tail: VecDeque<String>,
    headline: Vec<String>,
    capturing_headline: bool,
}

impl StderrDiagnosticBuffer {
    pub fn new() -> Self {
        Self {
            tail: VecDeque::with_capacity(TAIL_LIMIT),
            headline: Vec::with_capacity(HEADLINE_LIMIT),
            capturing_headline: false,
        }
    }

    pub fn push_line(&mut self, line: String) {
        // Why: 仅捕获首个诊断头及其紧随的寄存器/原因行，避免后续重复或关机刷盘日志覆盖核心崩溃点。
        if self.headline.is_empty() && is_diagnostic_header(&line) {
            self.capturing_headline = true;
        }
        if self.capturing_headline {
            self.headline.push(line.clone());
            if self.headline.len() >= HEADLINE_LIMIT {
                self.capturing_headline = false;
            }
        }

        if self.tail.len() >= TAIL_LIMIT {
            self.tail.pop_front();
        }
        self.tail.push_back(line);
    }

    pub fn format_detail(&self) -> Option<String> {
        if self.tail.is_empty() && self.headline.is_empty() {
            return None;
        }
        if let Some(first_head) = self.headline.first() {
            let head_in_tail = self.tail.iter().any(|line| line == first_head);
            if !head_in_tail {
                let mut parts = Vec::with_capacity(self.headline.len() + 1 + self.tail.len());
                parts.extend(self.headline.iter().cloned());
                parts.push("...".to_string());
                parts.extend(self.tail.iter().cloned());
                return Some(parts.join("\n"));
            }
        }
        let lines: Vec<String> = self.tail.iter().cloned().collect();
        Some(lines.join("\n"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_fatal_headline_when_stack_trace_overflows_tail() {
        let mut buf = StderrDiagnosticBuffer::new();
        buf.push_line("[MILESTONE] EntryIdleScreen".to_string());
        buf.push_line("[FATAL] kal_fatal_error_handler @ 0x0026595c code=0xb03".to_string());
        buf.push_line("  PC=0x0026595c (kal_fatal_error_handler)".to_string());
        buf.push_line("  LR=0x0008047d (INT_SystemReset_Check+0x15)".to_string());
        buf.push_line("  R0=0x00000b03 R1=0x50103258".to_string());
        buf.push_line("Stack backtrace:".to_string());
        for i in 0..24 {
            buf.push_line(format!("  [SP+0x{:02x}] 0x00000000 (INT_Vectors)", i * 4));
        }
        buf.push_line("[SD] Synced host directory /tmp/sd: written=0".to_string());

        let detail = buf.format_detail().expect("detail should be present");
        assert!(detail.contains("[FATAL] kal_fatal_error_handler"));
        assert!(detail.contains("INT_SystemReset_Check"));
        assert!(detail.contains("..."));
        assert!(detail.contains("[SD] Synced host directory"));
    }

    #[test]
    fn does_not_duplicate_headline_when_still_inside_tail() {
        let mut buf = StderrDiagnosticBuffer::new();
        buf.push_line("[ASSERT #1] foo.c:42 expr='x != 0'".to_string());
        buf.push_line("  PC=0x00100000".to_string());
        buf.push_line("  LR=0x00100010".to_string());

        let detail = buf.format_detail().expect("detail should be present");
        assert_eq!(detail.matches("[ASSERT #1]").count(), 1);
        assert!(!detail.contains("\n...\n"));
    }

    #[test]
    fn returns_none_when_empty() {
        let buf = StderrDiagnosticBuffer::new();
        assert!(buf.format_detail().is_none());
    }
}

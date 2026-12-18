"use client";

import { Component, type ReactNode } from "react";

/**
 * Keeps one broken panel (typically the WebGL view) from taking the whole dashboard down. It shows `fallback`,
 * then tries to render the children again every `retryMs`, so a dashboard left open recovers by itself.
 */
export default class ErrorBoundary extends Component<{ children: ReactNode; fallback: ReactNode; retryMs?: number }, { failed: boolean }> {
  state = { failed: false };
  private timer?: ReturnType<typeof setTimeout>;
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error("[TwinCare] a panel crashed; retrying shortly", error);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.setState({ failed: false }), this.props.retryMs ?? 5000);
  }
  componentWillUnmount() {
    clearTimeout(this.timer);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

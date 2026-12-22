import React from "react";

interface Props {
  /** The part of the page inside, named in the message. */
  label: string;
  /** Changing this value retries rendering, e.g. after another run is selected. */
  resetKey?: string;
  children: React.ReactNode;
}

/** Keeps one broken view from blanking the whole dashboard. */
export class ErrorBoundary extends React.Component<Props, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error(`[agent-minions] ${this.props.label} failed to render:`, error);
  }

  componentDidUpdate(prev: Props) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="drawer-section" role="alert" style={{ padding: 16 }}>
        <h2>{this.props.label} could not be shown</h2>
        <p>{this.state.error.message}</p>
        <button type="button" className="btn" style={{ marginTop: 10 }} onClick={() => this.setState({ error: null })}>
          Try again
        </button>
      </div>
    );
  }
}

import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  failed: boolean;
}

/**
 * Last-resort recovery for render crashes. A lock already has its own
 * boundary; this one keeps a bad screen from leaving the player on a
 * blank page after a raid or duel.
 */
export class AppErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[AppErrorBoundary]', error, info);
  }

  private recover = () => {
    this.setState({ failed: false });
    window.location.assign('/');
  };

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="starter-vault" role="alert">
        <h1>The vault hit a snag</h1>
        <p className="ds-caption">Your progress is still on this device. Head home and start the next raid or duel from there.</p>
        <button className="btn-neon starter-vault__cta" onClick={this.recover}>Back to Home</button>
      </div>
    );
  }
}

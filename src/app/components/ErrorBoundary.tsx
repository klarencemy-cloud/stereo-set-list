import { Component, type ErrorInfo, type ReactNode } from "react";
import { WarnIcon } from "./Icons";
import { SceneLayout } from "./ScenePage";

interface Props {
  children: ReactNode;
  /** When this changes (e.g. the page address), the boundary clears its error. */
  resetKey?: unknown;
  onReload?: () => void;
}

interface State {
  failed: boolean;
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack);
  }

  componentDidUpdate(prev: Props) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  reload = () => {
    if (this.props.onReload) this.props.onReload();
    else window.location.reload();
  };

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <SceneLayout inRing={<WarnIcon />}>
        <div role="alert">
          <h1>Something went wrong</h1>
        </div>
        <div className="actions">
          <button type="button" className="btn primary" onClick={this.reload}>
            Reload
          </button>
        </div>
      </SceneLayout>
    );
  }
}

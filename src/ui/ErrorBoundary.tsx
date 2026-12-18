import { Component, type ComponentChildren } from 'preact';

/** Failure stays local: a broken screen shows its error, the rest of the app keeps working. */
export class ErrorBoundary extends Component<{ children: ComponentChildren }, { error: Error | null }> {
  state = { error: null as Error | null };
  componentDidCatch(error: Error) {
    console.error(error);
    this.setState({ error });
  }
  render() {
    if (this.state.error) {
      return (
        <div class="card error">
          <h2>This screen hit a problem</h2>
          <p>{this.state.error.message}</p>
          <p class="muted">Your data is safe. Other screens still work.</p>
          <a class="btn" href="#/home">Back to Today</a>
        </div>
      );
    }
    return this.props.children;
  }
}

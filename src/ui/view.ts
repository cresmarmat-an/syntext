// A view the side bar, the panel or the phone drawer can show.
export interface WorkbenchView {
    readonly title: string;
    readonly element: HTMLElement;
    // Buttons for the view's header, such as New File or Clear.
    readonly actions: readonly HTMLElement[];
    focus(): void;
    // Told when the view comes on screen or leaves it, so hidden views can skip work.
    setVisible?(visible: boolean): void;
}

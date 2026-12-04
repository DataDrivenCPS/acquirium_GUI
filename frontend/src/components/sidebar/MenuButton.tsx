import './Sidebar.css'

type MenuButtonProps = {
  controls: string // id of the sidebar this button shows and hides
  open: boolean
  onToggle: () => void
}

// The three-line button in the page's top-left corner. The lines are decoration, so they are hidden from screen
// readers, which hear "Menu" and whether it is expanded.
function MenuButton({ controls, open, onToggle }: MenuButtonProps) {
  return (
    <button type="button" className="menu-button" aria-label="Menu" aria-expanded={open} aria-controls={controls} onClick={onToggle}>
      <span aria-hidden="true" className="menu-button-lines" />
    </button>
  )
}

export default MenuButton

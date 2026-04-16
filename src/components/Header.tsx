import { Search } from 'lucide-react';

export default function Header() {
  return (
    <header className="border-b border-line p-8 flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <Search className="w-8 h-8" />
        <h1 className="text-4xl font-bold tracking-tighter uppercase">Mythos SEO Engine</h1>
      </div>
      <div className="flex items-center gap-4">
        <span className="col-header">Framework: Structural Reasoning (Mythos)</span>
        <span className="col-header">Status: Operational</span>
      </div>
      <p className="text-sm opacity-70 max-w-2xl mt-4">
        Data is good at being true. AI is good at reasoning across complexity. 
        Humans are good at making judgement calls. This engine occupies the middle layer.
      </p>
    </header>
  );
}

import { genres, movies, series } from '../home/homeDemoData'
import { DiscoveryExperience, type DiscoveryProps } from './DiscoveryPage'
import type { DiscoveryMovie } from './discoveryModel'
const items: DiscoveryMovie[] = [...movies, ...series].map((movie, index) => ({ ...movie, country: ['United States', 'Japan', 'France'][index % 3], language: ['English', 'Japanese', 'French'][index % 3], popularity: 100 - index * 3 }))
export default function DiscoveryDemo(props: DiscoveryProps) { return <DiscoveryExperience {...props} demo items={items} genres={genres} loading={false} error={false} hasMore={false} loadMore={() => {}} retry={() => {}} /> }

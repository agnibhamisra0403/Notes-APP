import React, { useState, useCallback } from 'react';
import { 
  StyleSheet, View, Text, TouchableOpacity, FlatList, 
  Dimensions, StatusBar, Modal, TextInput, ScrollView, Alert, Image
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import { Canvas, Path, Group } from "@shopify/react-native-skia";

const COLORS = {
  primary: '#1E3765', accent: '#007FA3', background: '#F8F9FA',
  cardBackground: '#FFFFFF', textLight: '#FFFFFF', textDark: '#333333',
  border: '#E9ECEF', placeholder: '#ADB5BD', modalOverlay: 'rgba(0, 0, 0, 0.5)',
};

const { width } = Dimensions.get('window');
const numColumns = 3; 
const notebookWidth = (width - 80) / numColumns; 

// Math to scale the ink and photos down to the library card size
const ACTUAL_PAGE_WIDTH = (width - 250) * 0.85; 
const CARD_SCALE = notebookWidth / ACTUAL_PAGE_WIDTH;

const PAPER_TEMPLATES = ['Blank', 'Dotted', 'Squared', 'Ruled Narrow', 'Ruled Wide'];
const STORAGE_KEY = '@notebook_library';

export default function LibraryScreen() {
  const router = useRouter();
  const [notebooks, setNotebooks] = useState([]);

  // Modal State
  const [isModalVisible, setModalVisible] = useState(false);
  const [newTitle, setNewTitle] = useState('Untitled Notebook');
  const [selectedTemplate, setSelectedTemplate] = useState('Ruled Wide');
  const [coverImage, setCoverImage] = useState(null);

  // --- LOAD DATA & MIGRATION ---
  useFocusEffect(
    useCallback(() => {
      const loadNotebooks = async () => {
        try {
          const savedNotebooks = await AsyncStorage.getItem(STORAGE_KEY);
          if (savedNotebooks !== null) {
            const library = JSON.parse(savedNotebooks);
            
            const migratedLibrary = library.map(notebook => {
              if (!notebook.pages) return notebook;
              const updatedPages = notebook.pages.map(page => ({
                ...page,
                images: page.images || [] 
              }));
              return { ...notebook, pages: updatedPages };
            });

            setNotebooks(migratedLibrary);
          }
        } catch (error) {
          console.error("Failed to load notebooks", error);
        }
      };
      loadNotebooks();
    }, [])
  );

  const pickCoverImage = async () => {
    let result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [8.5, 11],
      quality: 1,
    });

    if (!result.canceled) {
      setCoverImage(result.assets[0].uri);
    }
  };

  const handleCreateNotebook = async () => {
    const newId = Date.now().toString();
    
    const initialPages = coverImage 
      ? [
          { id: `page-${Date.now()}-cover`, backgroundURI: coverImage, strokes: [], images: [] },
          { id: `page-${Date.now()}-1`, strokes: [], images: [] }
        ]
      : [
          { id: `page-${Date.now()}-1`, strokes: [], images: [] }
        ];

    const newNotebook = {
      id: newId,
      title: newTitle || 'Untitled Notebook',
      template: selectedTemplate,
      coverImage: coverImage,
      pages: initialPages
    };
    
    const updatedNotebooks = [...notebooks, newNotebook];
    setNotebooks(updatedNotebooks);
    
    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(updatedNotebooks));
    } catch (error) {
      console.error("Failed to save notebook", error);
    }
    
    setModalVisible(false);
    setNewTitle('Untitled Notebook');
    setCoverImage(null);
    router.push(`/notebook/${newId}`); 
  };

  const handleDeleteNotebook = (id, title) => {
    Alert.alert(
      "Delete Notebook",
      `Are you sure you want to delete "${title}"? This cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        { 
          text: "Delete", 
          style: "destructive",
          onPress: async () => {
            const updatedNotebooks = notebooks.filter(notebook => notebook.id !== id);
            setNotebooks(updatedNotebooks);
            try {
              await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(updatedNotebooks));
            } catch (error) {
              console.error("Failed to delete notebook", error);
            }
          }
        }
      ]
    );
  };

  const renderNotebook = ({ item }) => (
    <TouchableOpacity 
      style={styles.notebookCard}
      onPress={() => router.push(`/notebook/${item.id}`)}
      onLongPress={() => handleDeleteNotebook(item.id, item.title)}
    >
      <View style={styles.notebookCover}>
        {item.coverImage ? (
          <Image source={{ uri: item.coverImage }} style={styles.coverImageStyle} />
        ) : (
          <Text style={styles.coverText}>{item.title.charAt(0)}</Text>
        )}

        {/* THE FIX: Overlay that renders both Uploaded Photos and Ink onto the Library Card */}
        {item.pages && item.pages[0] && (
          <View style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]} pointerEvents="none">
            
            {/* 1. Render Scaled Photos */}
            {item.pages[0].images && item.pages[0].images.map(img => (
              <View key={`thumb-img-${img.id}`} style={{
                position: 'absolute',
                left: img.x * CARD_SCALE,
                top: img.y * CARD_SCALE,
                transform: [{ scale: img.scale }, { rotate: `${img.rotation}deg` }]
              }}>
                <Image source={{ uri: img.uri }} style={{ width: 300 * CARD_SCALE, height: 300 * CARD_SCALE, resizeMode: 'contain' }} />
              </View>
            ))}

            {/* 2. Render Scaled Ink */}
            {item.pages[0].strokes && item.pages[0].strokes.length > 0 && (
              <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
                <Group transform={[{ scale: CARD_SCALE }]}>
                  {item.pages[0].strokes.map((stroke, sIdx) => (
                    <Path
                      key={`cover-stroke-${sIdx}`}
                      path={stroke.svg}
                      color={stroke.tool.color}
                      style="stroke"
                      strokeWidth={stroke.tool.strokeWidth}
                      blendMode={stroke.tool.blendMode}
                    />
                  ))}
                </Group>
              </Canvas>
            )}
            
          </View>
        )}
      </View>
      <Text style={styles.notebookTitle} numberOfLines={1}>{item.title}</Text>
      <Text style={styles.pageCount}>{item.template} • {item.pages ? item.pages.length : 1} Pages</Text>
    </TouchableOpacity>
  );

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />
      
      <View style={styles.header}>
        <Text style={styles.headerTitle}>My Library</Text>
        <TouchableOpacity style={styles.newButton} onPress={() => setModalVisible(true)}>
          <Text style={styles.newButtonText}>+ New</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={notebooks}
        keyExtractor={(item) => item.id}
        renderItem={renderNotebook}
        numColumns={numColumns}
        contentContainerStyle={styles.gridContainer}
      />

      <Modal animationType="fade" transparent={true} visible={isModalVisible} onRequestClose={() => setModalVisible(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <TouchableOpacity onPress={() => { setModalVisible(false); setCoverImage(null); }}>
                <Text style={styles.cancelText}>Cancel</Text>
              </TouchableOpacity>
              <Text style={styles.modalTitle}>New Notebook</Text>
              <TouchableOpacity style={styles.createButton} onPress={handleCreateNotebook}>
                <Text style={styles.createButtonText}>Create</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.modalBodyTop}>
              <View style={styles.previewSection}>
                <View style={styles.previewColumn}>
                  <Text style={styles.previewLabel}>COVER</Text>
                  <View style={[styles.previewBox, { backgroundColor: COLORS.primary, overflow: 'hidden' }]}>
                    {coverImage && <Image source={{ uri: coverImage }} style={{ width: '100%', height: '100%' }} />}
                  </View>
                  <Text style={styles.previewSubLabel}>Title Page</Text>
                </View>
                <View style={styles.previewColumn}>
                  <Text style={styles.previewLabel}>PAPER</Text>
                  <View style={styles.previewBox} />
                  <Text style={[styles.previewSubLabel, { color: COLORS.accent }]}>{selectedTemplate}</Text>
                </View>
              </View>

              <View style={styles.settingsSection}>
                <View style={styles.inputRow}>
                  <Text style={styles.inputLabel}>Name</Text>
                  <TextInput style={styles.textInput} value={newTitle} onChangeText={setNewTitle} selectTextOnFocus={true} />
                </View>
                
                <TouchableOpacity style={styles.dummyRow} onPress={pickCoverImage}>
                  <Text style={styles.inputLabel}>Title Page Image</Text>
                  <Text style={[styles.dummyValue, { color: COLORS.accent }]}>
                    {coverImage ? 'Change Image' : 'Upload from Photos'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.templatesSection}>
              <Text style={styles.templatesHeader}>Paper Templates</Text>
              <Text style={styles.templatesSubHeader}>Essentials</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.templateScroll}>
                {PAPER_TEMPLATES.map((template) => (
                  <TouchableOpacity key={template} style={styles.templateOption} onPress={() => setSelectedTemplate(template)}>
                    <View style={[styles.templatePaperBox, selectedTemplate === template && styles.templatePaperBoxActive]} />
                    <Text style={styles.templateName}>{template}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingTop: 60, paddingBottom: 20, paddingHorizontal: 30, backgroundColor: COLORS.primary,
  },
  headerTitle: { fontSize: 28, fontWeight: 'bold', color: COLORS.textLight },
  newButton: { backgroundColor: COLORS.accent, paddingVertical: 10, paddingHorizontal: 20, borderRadius: 8 },
  newButtonText: { color: COLORS.textLight, fontSize: 16, fontWeight: '600' },
  gridContainer: { padding: 20 },
  notebookCard: { width: notebookWidth, margin: 10, alignItems: 'center' },
  notebookCover: {
    width: '100%', aspectRatio: 3/4, backgroundColor: COLORS.cardBackground,
    borderRadius: 8, borderWidth: 1, borderColor: COLORS.border,
    justifyContent: 'center', alignItems: 'center',
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.1, shadowRadius: 4, elevation: 3,
    overflow: 'hidden'
  },
  coverImageStyle: { width: '100%', height: '100%', resizeMode: 'cover' },
  coverText: { fontSize: 48, color: COLORS.placeholder, fontWeight: 'bold' },
  notebookTitle: { marginTop: 10, fontSize: 16, fontWeight: '600', color: COLORS.textDark },
  pageCount: { fontSize: 14, color: COLORS.placeholder, marginTop: 4 },
  modalOverlay: { flex: 1, backgroundColor: COLORS.modalOverlay, justifyContent: 'center', alignItems: 'center' },
  modalContainer: { width: '80%', maxWidth: 700, backgroundColor: COLORS.cardBackground, borderRadius: 12, overflow: 'hidden' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 15, borderBottomWidth: 1, borderColor: COLORS.border, backgroundColor: '#f9f9f9' },
  cancelText: { color: COLORS.accent, fontSize: 16 },
  modalTitle: { fontSize: 18, fontWeight: 'bold', color: COLORS.textDark },
  createButton: { backgroundColor: COLORS.accent, paddingVertical: 6, paddingHorizontal: 16, borderRadius: 15 },
  createButtonText: { color: COLORS.textLight, fontWeight: '600' },
  modalBodyTop: { flexDirection: 'row', padding: 20, borderBottomWidth: 1, borderColor: COLORS.border },
  previewSection: { flexDirection: 'row', flex: 1, justifyContent: 'space-around', borderRightWidth: 1, borderColor: COLORS.border, paddingRight: 20 },
  previewColumn: { alignItems: 'center' },
  previewLabel: { fontSize: 12, color: COLORS.placeholder, marginBottom: 8, fontWeight: 'bold' },
  previewBox: { width: 90, height: 120, backgroundColor: '#fff', borderWidth: 1, borderColor: '#ddd', borderRadius: 4, shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 3, shadowOffset: { width: 0, height: 2 } },
  previewSubLabel: { marginTop: 8, fontSize: 14, color: COLORS.textDark },
  settingsSection: { flex: 1, paddingLeft: 20, justifyContent: 'center' },
  inputRow: { marginBottom: 15 },
  inputLabel: { fontSize: 14, color: COLORS.placeholder, marginBottom: 5 },
  textInput: { backgroundColor: '#f0f0f0', padding: 10, borderRadius: 6, fontSize: 16, color: COLORS.textDark },
  dummyRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1, borderColor: '#eee' },
  dummyValue: { color: COLORS.placeholder, fontWeight: '600' },
  templatesSection: { padding: 20 },
  templatesHeader: { fontSize: 18, fontWeight: 'bold', marginBottom: 5, color: COLORS.textDark },
  templatesSubHeader: { fontSize: 14, fontWeight: 'bold', color: COLORS.textDark, marginBottom: 15 },
  templateScroll: { paddingBottom: 10 },
  templateOption: { alignItems: 'center', marginRight: 20 },
  templatePaperBox: { width: 80, height: 110, backgroundColor: '#fff', borderWidth: 1, borderColor: '#ccc', borderRadius: 4 },
  templatePaperBoxActive: { borderColor: COLORS.accent, borderWidth: 3 },
  templateName: { marginTop: 8, fontSize: 12, color: COLORS.textDark }
});